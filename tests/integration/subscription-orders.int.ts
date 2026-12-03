// Pedidos de plano e códigos promocionais na base de testes (doc. 04 §6, decidido a 03/11/2026): só se vende
// sobre versões publicadas, preço do dia congelado, upgrade com os dias que faltam em desconto, mudança para
// menos na renovação, um pedido por pagar de cada vez, códigos de 10, 15, 25 ou 30% que nunca se juntam ao
// upgrade, nada muda depois de feito e a tarefa agendada expira o que passou do prazo.
// Os planos à venda são versões privadas publicadas só para as empresas de teste: o catálogo público fica
// em rascunho (D-04). npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import type { AuditEntry } from "../../src/modules/audit/domain/audit-entry.ts";
import { ORDER_MESSAGES } from "../../src/modules/subscriptions/domain/orders.ts";
import { cancelOrder, orderStatus, pendingOrder, placeOrder, quoteFor } from "../../src/modules/subscriptions/orders-store.ts";
import { createSubscriptionScheduler } from "../../src/modules/subscriptions/scheduler.ts";
import { ensureSubscription } from "../../src/modules/subscriptions/store.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;
const HOUR = 3_600_000;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

/** Preços da matriz decidida a 01/11/2026 (doc. 04). */
const PRICES = {
  START: { MONTHLY: "6500" },
  ESSENCIAL: { QUARTERLY: "20000", SEMIANNUAL: "38000", ANNUAL: "72000" },
  PRO: { QUARTERLY: "24000", SEMIANNUAL: "45600", ANNUAL: "86400" },
  MAX: { QUARTERLY: "30000", SEMIANNUAL: "57000", ANNUAL: "108000" },
} as const;
const LIMITS = { START: [1, 20], ESSENCIAL: [2, 50], PRO: [4, 200], MAX: [8, 500] } as const;

describe("pedidos de plano e códigos promocionais", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const run = randomUUID().slice(0, 8);
  const owner = `user-orders-${run}`;

  async function company(label: string, opts: { forSale?: boolean } = {}) {
    const id = `orders-${label}-${run}`;
    await base.organization.create({ data: { id, name: `Empresa ${label}`, slug: id, createdAt: new Date() } });
    await ensureSubscription(base, id);
    const versions: Record<string, string> = {};
    if (opts.forSale) {
      // Versões privadas desta empresa, publicadas: só ela as vê, o catálogo público não muda.
      for (const [code, prices] of Object.entries(PRICES)) {
        const [users, documentsPerMonth] = LIMITS[code as keyof typeof LIMITS];
        const v = await base.planVersion.create({
          data: { planCode: code, version: 10_000 + randomInt(1, 1_000_000_000), tenantId: id, limits: { users, documentsPerMonth } },
        });
        for (const [duration, amount] of Object.entries(prices)) {
          await base.planPrice.create({ data: { planVersionId: v.id, duration, amount } });
        }
        await base.planVersion.update({ where: { id: v.id }, data: { status: "published", publishedAt: new Date(), publishedBy: "test" } });
        versions[code] = v.id;
      }
    }
    return { id, versions };
  }

  /** Contrato pago criado directamente na base (na aplicação só nasce do pagamento, Fase 5). */
  async function activeContract(tenant: { id: string; versions: Record<string, string> }, plan: keyof typeof PRICES, duration: string, opts: { startedDaysAgo: number; days: number; paid: string; now?: Date }) {
    const startsAt = new Date((opts.now ?? new Date()).getTime() - opts.startedDaysAgo * DAY);
    const c = await base.subscriptionContract.create({
      data: {
        tenantId: tenant.id,
        planVersionId: tenant.versions[plan],
        duration,
        baseAmount: opts.paid,
        paidAmount: opts.paid,
        limitsSnapshot: { users: LIMITS[plan][0], documentsPerMonth: LIMITS[plan][1] },
        featuresSnapshot: [],
        startsAt,
        endsAt: new Date(startsAt.getTime() + opts.days * DAY),
        paymentId: `pay-${randomUUID()}`,
      },
    });
    await base.subscription.update({ where: { tenantId: tenant.id }, data: { status: "active", currentContractId: c.id, periodEndsAt: c.endsAt } });
    return c;
  }

  async function promo(over: Partial<{ code: string; validFrom: Date; percent: number; maxUses: number; maxUsesPerTenant: number; firstPurchaseOnly: boolean; planCodes: string[]; durations: string[] }> = {}) {
    return base.promoCode.create({
      data: {
        code: `T${run.toUpperCase()}${randomInt(1000, 9999)}`,
        percent: 15,
        validFrom: new Date(Date.now() - DAY),
        validUntil: new Date(Date.now() + 30 * DAY),
        maxUses: 10,
        planCodes: ["START", "ESSENCIAL", "PRO", "MAX"],
        durations: ["MONTHLY", "QUARTERLY", "SEMIANNUAL", "ANNUAL"],
        createdBy: "super-admin-test",
        ...over,
      },
    });
  }

  before(async () => {
    base = createPrismaClient(url!);
    await base.user.create({ data: { id: owner, name: "Dono", email: `delivered+orders-${run}@resend.dev`, emailVerified: true } });
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("nada se vende sobre o catálogo em rascunho (D-04), nem o ENTERPRISE", async () => {
    const A = await company("rascunho");
    assert.deepEqual(await quoteFor(base, A.id, { planCode: "PRO", duration: "QUARTERLY" }, new Date()), { ok: false, error: ORDER_MESSAGES.notForSale });
    assert.deepEqual(await quoteFor(base, A.id, { planCode: "PRO", duration: "MONTHLY" }, new Date()), { ok: false, error: ORDER_MESSAGES.notForSale });
    assert.deepEqual(await quoteFor(base, A.id, { planCode: "ENTERPRISE", duration: "ANNUAL" }, new Date()), { ok: false, error: ORDER_MESSAGES.enterprise });
    assert.deepEqual(await placeOrder(base, A.id, owner, { planCode: "PRO", duration: "QUARTERLY" }), { ok: false, error: ORDER_MESSAGES.notForSale });
  });

  test("compra no trial: preço do dia, começa no pagamento, um pedido por pagar de cada vez, cancelar liberta", async () => {
    const A = await company("compra", { forSale: true });
    const now = new Date();
    const placed = await placeOrder(base, A.id, owner, { planCode: "PRO", duration: "QUARTERLY" }, now);
    assert.ok(placed.ok, JSON.stringify(placed));
    assert.equal(placed.quote.kind, "purchase");
    assert.equal(placed.quote.startsOn, "payment");
    assert.equal(placed.quote.amountDue, "24000.00");
    const row = await base.subscriptionOrder.findUniqueOrThrow({ where: { id: placed.orderId } });
    assert.equal(row.status, "pending");
    assert.equal(row.planVersionId, A.versions.PRO);
    assert.equal(row.expiresAt.getTime(), now.getTime() + 72 * HOUR, "o prazo da referência gerada com o pedido");

    assert.deepEqual(await placeOrder(base, A.id, owner, { planCode: "MAX", duration: "ANNUAL" }), { ok: false, error: ORDER_MESSAGES.pendingExists });
    assert.equal((await pendingOrder(base, A.id))?.id, placed.orderId);
    assert.equal(await orderStatus(base, A.id, placed.orderId), "pending");
    assert.equal(await orderStatus(base, A.id, placed.orderId, new Date(now.getTime() + 72 * HOUR)), "expired", "fora do prazo já não está por pagar");
    assert.equal(await cancelOrder(base, A.id, placed.orderId), true);
    assert.equal(await orderStatus(base, A.id, placed.orderId), "cancelled");
    assert.equal(await cancelOrder(base, A.id, placed.orderId), false, "cancelar duas vezes não faz nada");
    assert.equal(await pendingOrder(base, A.id), null);
    assert.ok((await placeOrder(base, A.id, owner, { planCode: "MAX", duration: "ANNUAL" })).ok);
  });

  test("upgrade imediato: os dias que faltam convertem-se em desconto; códigos não se juntam", async () => {
    const A = await company("upgrade", { forSale: true });
    const now = new Date();
    const current = await activeContract(A, "PRO", "QUARTERLY", { startedDaysAgo: 30, days: 92, paid: "24000", now });
    const code = await promo();
    assert.deepEqual(await quoteFor(base, A.id, { planCode: "MAX", duration: "ANNUAL", promoCode: code.code }, now), { ok: false, error: ORDER_MESSAGES.promoWithUpgrade });
    const placed = await placeOrder(base, A.id, owner, { planCode: "MAX", duration: "ANNUAL" }, now);
    assert.ok(placed.ok, JSON.stringify(placed));
    assert.equal(placed.quote.kind, "upgrade");
    // 92 dias de contrato, 62 por usar: 24000 × 62 / 92 = 16173,91… → 16173
    assert.equal(placed.quote.remainingDays, 62);
    assert.equal(placed.quote.daysDiscount, "16173.00");
    assert.equal(placed.quote.amountDue, "91827.00");
    const row = await base.subscriptionOrder.findUniqueOrThrow({ where: { id: placed.orderId } });
    assert.equal(row.currentContractId, current.id);
    assert.equal(row.promoCodeId, null);
    // Mais meses no mesmo nível também é upgrade imediato.
    await cancelOrder(base, A.id, placed.orderId);
    const longer = await quoteFor(base, A.id, { planCode: "PRO", duration: "ANNUAL" }, now);
    assert.ok(longer.ok && longer.quote.kind === "upgrade");
  });

  test("plano menor ou menos meses: fica para a renovação, com o preço do dia do pedido, até a conta pausar", async () => {
    const A = await company("downgrade", { forSale: true });
    const current = await activeContract(A, "PRO", "ANNUAL", { startedDaysAgo: 300, days: 365, paid: "86400" });
    const now = new Date();
    const placed = await placeOrder(base, A.id, owner, { planCode: "START", duration: "MONTHLY" }, now);
    assert.ok(placed.ok, JSON.stringify(placed));
    assert.equal(placed.quote.kind, "renewal");
    assert.equal(placed.quote.startsOn, "period_end");
    assert.equal(placed.quote.amountDue, "6500.00");
    assert.equal(placed.quote.daysDiscount, "0.00");
    const row = await base.subscriptionOrder.findUniqueOrThrow({ where: { id: placed.orderId } });
    assert.equal(row.currentContractId, current.id);
    assert.equal(row.expiresAt.getTime(), now.getTime() + 72 * HOUR, "a renovação também espera só o prazo da referência");
    assert.ok(row.expiresAt < new Date(current.endsAt.getTime() + 7 * DAY));
  });

  test("código promocional: desconto congelado, reservado enquanto o pedido espera, primeira compra e limites", async () => {
    const A = await company("promo-a", { forSale: true });
    const B = await company("promo-b", { forSale: true });
    const code = await promo({ percent: 15, maxUses: 1, firstPurchaseOnly: true, planCodes: ["PRO"], durations: ["QUARTERLY"] });

    assert.deepEqual(await quoteFor(base, A.id, { planCode: "MAX", duration: "QUARTERLY", promoCode: code.code }, new Date()), { ok: false, error: ORDER_MESSAGES.promoNotEligible });
    const placed = await placeOrder(base, A.id, owner, { planCode: "PRO", duration: "QUARTERLY", promoCode: ` ${code.code.toLowerCase()} ` });
    assert.ok(placed.ok, JSON.stringify(placed));
    assert.equal(placed.quote.promoDiscount, "3600.00");
    assert.equal(placed.quote.amountDue, "20400.00");

    // Reservado: com uma utilização só, a outra empresa não o consegue enquanto A não pagar ou cancelar.
    assert.deepEqual(await placeOrder(base, B.id, owner, { planCode: "PRO", duration: "QUARTERLY", promoCode: code.code }), { ok: false, error: ORDER_MESSAGES.promoExhausted });
    await cancelOrder(base, A.id, placed.orderId);
    assert.ok((await placeOrder(base, B.id, owner, { planCode: "PRO", duration: "QUARTERLY", promoCode: code.code })).ok);

    // Só primeira compra: uma empresa que já teve contrato não o usa.
    const C = await company("promo-c", { forSale: true });
    await activeContract(C, "START", "MONTHLY", { startedDaysAgo: 40, days: 30, paid: "6500" });
    await base.subscription.update({ where: { tenantId: C.id }, data: { status: "expired" } });
    const second = await promo({ firstPurchaseOnly: true });
    assert.deepEqual(await quoteFor(base, C.id, { planCode: "PRO", duration: "QUARTERLY", promoCode: second.code }, new Date()), { ok: false, error: ORDER_MESSAGES.promoFirstPurchase });
    assert.deepEqual(await quoteFor(base, C.id, { planCode: "PRO", duration: "QUARTERLY", promoCode: "NAOEXISTE" }, new Date()), { ok: false, error: ORDER_MESSAGES.promoInvalid });
  });

  test("a base guarda as regras dos códigos: 10, 15, 25 ou 30%, nunca ENTERPRISE, não se apagam nem mudam, só se desactivam", async () => {
    await rejectsWith(promo({ percent: 20 }), "23514");
    await rejectsWith(promo({ percent: 50 }), "23514");
    await rejectsWith(promo({ planCodes: ["PRO", "ENTERPRISE"] }), "23514");
    await rejectsWith(promo({ planCodes: [] }), "23514");
    await rejectsWith(promo({ code: "ab" }), "23514");
    for (const percent of [10, 15, 25, 30]) await promo({ percent });

    const code = await promo();
    await rejectsWith(base.promoCode.update({ where: { id: code.id }, data: { percent: 30 } }), "42501");
    await rejectsWith(base.promoCode.update({ where: { id: code.id }, data: { maxUses: 1000 } }), "42501");
    await rejectsWith(base.promoCode.delete({ where: { id: code.id } }), "42501");
    await rejectsWith(base.promoCode.update({ where: { id: code.id }, data: { active: false } }), "23514");
    await base.promoCode.update({ where: { id: code.id }, data: { active: false, deactivatedAt: new Date(), deactivatedBy: "super-admin-test" } });
    await rejectsWith(base.promoCode.update({ where: { id: code.id }, data: { active: true, deactivatedAt: null, deactivatedBy: null } }), "42501");
  });

  test("um pedido feito não muda: só o estado, uma vez; valores incoerentes são recusados pela base", async () => {
    const A = await company("imutavel", { forSale: true });
    const placed = await placeOrder(base, A.id, owner, { planCode: "START", duration: "MONTHLY" });
    assert.ok(placed.ok);
    const id = placed.orderId;
    await rejectsWith(base.subscriptionOrder.update({ where: { id }, data: { amountDue: "1", baseAmount: "1" } }), "42501");
    await rejectsWith(base.subscriptionOrder.update({ where: { id }, data: { status: "pending", expiresAt: new Date(Date.now() + 999 * DAY) } }), "42501");
    await base.subscriptionOrder.update({ where: { id }, data: { status: "cancelled", closedAt: new Date() } });
    await rejectsWith(base.subscriptionOrder.update({ where: { id }, data: { status: "paid", closedAt: new Date() } }), "42501");

    const row = { tenantId: A.id, planVersionId: A.versions.START, duration: "MONTHLY", expiresAt: new Date(Date.now() + DAY), createdBy: owner };
    await rejectsWith(base.subscriptionOrder.create({ data: { ...row, kind: "purchase", baseAmount: "6500", amountDue: "6000" } }), "23514");
    await rejectsWith(base.subscriptionOrder.create({ data: { ...row, kind: "purchase", baseAmount: "6500", daysDiscount: "500", amountDue: "6000" } }), "23514");
    await rejectsWith(base.subscriptionOrder.create({ data: { ...row, kind: "renewal", baseAmount: "6500", amountDue: "6500" } }), "23514");
    await rejectsWith(base.subscriptionOrder.create({ data: { ...row, kind: "purchase", baseAmount: "6500", amountDue: "6500", promoPercent: 20 } }), "23514");
  });

  test("cinco pedidos ao mesmo tempo: fica exactamente um por pagar", async () => {
    const A = await company("concorrente", { forSale: true });
    const results = await Promise.all(Array.from({ length: 5 }, () => placeOrder(base, A.id, owner, { planCode: "PRO", duration: "SEMIANNUAL" })));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && r.error === ORDER_MESSAGES.pendingExists));
    assert.equal(await base.subscriptionOrder.count({ where: { tenantId: A.id, status: "pending" } }), 1);
  });

  test("tarefa agendada: o pedido fora do prazo expira uma vez, fica auditado e liberta o código", async () => {
    const A = await company("expira", { forSale: true });
    const code = await promo({ maxUses: 1, validFrom: new Date(Date.now() - 10 * DAY) });
    const past = new Date(Date.now() - 73 * HOUR);
    const placed = await placeOrder(base, A.id, owner, { planCode: "PRO", duration: "QUARTERLY", promoCode: code.code }, past);
    assert.ok(placed.ok);
    assert.equal(await pendingOrder(base, A.id), null, "fora do prazo já não aparece, mesmo antes da tarefa");
    const audits: AuditEntry[] = [];
    const scheduler = createSubscriptionScheduler(base, { enqueue: async () => {}, audit: async (e) => void audits.push(e), subscriptionUrl: "http://localhost:3000/app/subscription" });
    await Promise.all([scheduler.tick(), scheduler.tick()]);
    assert.equal((await base.subscriptionOrder.findUniqueOrThrow({ where: { id: placed.orderId } })).status, "expired");
    assert.equal(audits.filter((a) => a.action === "subscription.order_expired" && a.targetId === placed.orderId).length, 1);
    const B = await company("expira-b", { forSale: true });
    assert.ok((await placeOrder(base, B.id, owner, { planCode: "PRO", duration: "QUARTERLY", promoCode: code.code })).ok, "o código voltou a estar livre");
  });

  test("isolamento: os pedidos de A não se vêem nem se cancelam a partir de B", async () => {
    const A = await company("iso-a", { forSale: true });
    const B = await company("iso-b", { forSale: true });
    const placed = await placeOrder(base, A.id, owner, { planCode: "START", duration: "MONTHLY" });
    assert.ok(placed.ok);
    assert.equal(await cancelOrder(base, B.id, placed.orderId), false);
    assert.equal(await pendingOrder(base, B.id), null);
    assert.equal(await orderStatus(base, B.id, placed.orderId), null, "B não sabe o estado do pedido de A");
    assert.equal(await orderStatus(base, A.id, randomUUID()), null);
    assert.equal(await scopedToTenant(base, B.id).subscriptionOrder.count({ where: { id: placed.orderId } }), 0);
    assert.equal((await base.subscriptionOrder.findUniqueOrThrow({ where: { id: placed.orderId } })).status, "pending");
  });
});
