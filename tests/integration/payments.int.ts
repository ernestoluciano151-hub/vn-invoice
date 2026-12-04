// Pagamentos dos pedidos de plano na base de testes (Fase 5, doc. 05 §9). O fornecedor é um falso deste
// ficheiro: nenhuma chamada à EasyPay. O que se prova: o webhook nunca decide, a activação acontece uma vez só
// (mesmo com duas reconsultas ao mesmo tempo), um valor diferente ou um pedido já fechado vão para revisão, uma
// pista forjada não estraga nada, a base recusa voltar atrás e o histórico de webhooks é só de acrescentar.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import type { AuditEntry } from "../../src/modules/audit/domain/audit-entry.ts";
import type { ProviderCharge } from "../../src/modules/payments/domain/provider.ts";
import { parseWebhook } from "../../src/modules/payments/easypay/webhook.ts";
import {
  ensureReference,
  openAttempt,
  PAYMENT_MESSAGES,
  pendingAttempt,
  reconsultAttempts,
  recordWebhook,
  settleAttempt,
  type SettlementProvider,
} from "../../src/modules/payments/store.ts";
import { switchStartedContracts } from "../../src/modules/subscriptions/activation.ts";
import { ORDER_MESSAGES } from "../../src/modules/subscriptions/domain/orders.ts";
import { cancelOrder, expireOrders, ORDER_HAS_REFERENCE, placeOrder } from "../../src/modules/subscriptions/orders-store.ts";
import { ensureSubscription } from "../../src/modules/subscriptions/store.ts";
import { createPaymentReceivedNotifier } from "../../src/modules/subscriptions/payment-received-notifier.ts";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;
const HOUR = 3_600_000;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

/**
 * Fornecedor falso. Só responde pelas cobranças e identificadores deste teste; para os outros lança erro, para
 * que a reconsulta (que percorre a base toda) nunca mexa em tentativas de outros testes.
 */
function fakeProvider() {
  const charges = new Map<string, ProviderCharge>();
  const known = new Set<string>();
  const missing = new Set<string>();
  let created = 0;
  const provider: SettlementProvider = {
    name: "fake",
    async createReferenceCharge(input) {
      created += 1;
      known.add(input.merchantTransactionId);
      const charge: ProviderCharge = {
        providerChargeId: randomUUID(),
        merchantTransactionId: input.merchantTransactionId,
        amount: input.amount,
        currency: "AOA",
        state: "pending",
        reference: { number: String(randomInt(100_000_000, 999_999_999)), entity: "00123", dueDate: "2026-11-07T12:00:00" },
        feeAmount: null,
      };
      charges.set(charge.providerChargeId, charge);
      return { ...charge };
    },
    async getCharge(id) {
      const charge = charges.get(id);
      if (charge) return { ...charge };
      if (missing.has(id)) return null;
      throw new Error("fake: cobrança de outro teste");
    },
    async findChargeByMerchantTransactionId(merchantTransactionId) {
      if (!known.has(merchantTransactionId)) throw new Error("fake: identificador de outro teste");
      const found = [...charges.values()].find((c) => c.merchantTransactionId === merchantTransactionId);
      return found ? { ...found } : null;
    },
  };
  return {
    provider,
    created: () => created,
    /** Passa a responder por este identificador (tentativas do widget, sem cobrança criada por nós). */
    watch: (merchantTransactionId: string) => void known.add(merchantTransactionId),
    missing: (id: string) => void missing.add(id),
    /** O que a AppyPay diria depois de o cliente pagar (ou falhar). */
    settleCharge(merchantTransactionId: string, over: Partial<ProviderCharge>) {
      const charge = [...charges.values()].find((c) => c.merchantTransactionId === merchantTransactionId);
      if (charge) {
        Object.assign(charge, over);
        return charge;
      }
      known.add(merchantTransactionId);
      const fresh: ProviderCharge = { providerChargeId: randomUUID(), merchantTransactionId, amount: "0.00", currency: "AOA", state: "pending", reference: null, feeAmount: null, ...over };
      charges.set(fresh.providerChargeId, fresh);
      return fresh;
    },
  };
}

describe("pagamentos dos pedidos de plano", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const run = randomUUID().slice(0, 8);
  const owner = `user-payments-${run}`;
  const audits: AuditEntry[] = [];
  const audit = async (entry: AuditEntry) => void audits.push(entry);

  async function company(label: string) {
    const id = `payments-${label}-${run}`;
    await base.organization.create({ data: { id, name: `Empresa ${label}`, slug: id, createdAt: new Date() } });
    await ensureSubscription(base, id);
    // Versões privadas publicadas só para esta empresa (o catálogo público fica em rascunho, D-04).
    const versions: Record<string, string> = {};
    for (const [code, duration, amount, limits] of [
      ["START", "MONTHLY", "6500", { users: 1, documentsPerMonth: 20 }],
      ["PRO", "QUARTERLY", "24000", { users: 4, documentsPerMonth: 200 }],
      ["PRO", "ANNUAL", "86400", { users: 4, documentsPerMonth: 200 }],
    ] as const) {
      if (!versions[code]) {
        const v = await base.planVersion.create({ data: { planCode: code, version: 10_000 + randomInt(1, 1_000_000_000), tenantId: id, limits } });
        versions[code] = v.id;
      }
      await base.planPrice.create({ data: { planVersionId: versions[code], duration, amount } });
    }
    for (const v of Object.values(versions)) {
      await base.planVersion.update({ where: { id: v }, data: { status: "published", publishedAt: new Date(), publishedBy: "test" } });
    }
    return { id, versions };
  }

  async function order(tenantId: string, planCode = "PRO", duration = "QUARTERLY", now = new Date()) {
    const placed = await placeOrder(base, tenantId, owner, { planCode, duration }, now);
    assert.ok(placed.ok, JSON.stringify(placed));
    return placed.orderId;
  }

  async function referenceAttempt(tenantId: string, orderId: string, fake: ReturnType<typeof fakeProvider>) {
    const opened = await openAttempt(base, { tenantId, orderId, userId: owner, channel: "reference" });
    assert.ok(opened.ok, JSON.stringify(opened));
    fake.watch(opened.attempt.merchantTransactionId);
    return ensureReference(base, fake.provider, { tenantId, attemptId: opened.attempt.id, description: "Subscricao VN INVOICE" });
  }

  before(async () => {
    base = createPrismaClient(url!);
    await base.user.create({ data: { id: owner, name: "Dono", email: `delivered+payments-${run}@resend.dev`, emailVerified: true } });
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("tentativa: uma por pedido, o canal escolhido fica, a referência gera-se uma vez e o pedido deixa de se cancelar", async () => {
    const A = await company("abrir");
    const B = await company("outra");
    const fake = fakeProvider();
    const orderId = await order(A.id);

    assert.deepEqual(await openAttempt(base, { tenantId: B.id, orderId, userId: owner, channel: "reference" }), { ok: false, error: PAYMENT_MESSAGES.orderNotPending }, "o pedido de outra empresa não existe para B");
    const first = await openAttempt(base, { tenantId: A.id, orderId, userId: owner, channel: "reference" });
    assert.ok(first.ok && first.created);
    assert.equal(first.attempt.amount, "24000.00", "o valor é o do pedido, no servidor");
    assert.match(first.attempt.merchantTransactionId, /^[A-Za-z0-9]{1,15}$/);
    const again = await openAttempt(base, { tenantId: A.id, orderId, userId: owner, channel: "reference" });
    assert.ok(again.ok && !again.created && again.attempt.id === first.attempt.id);
    assert.deepEqual(await openAttempt(base, { tenantId: A.id, orderId, userId: owner, channel: "widget" }), { ok: false, error: PAYMENT_MESSAGES.otherChannel });
    fake.watch(first.attempt.merchantTransactionId);

    const withRef = await ensureReference(base, fake.provider, { tenantId: A.id, attemptId: first.attempt.id, description: "Subscricao VN INVOICE" });
    assert.ok(withRef.reference?.number);
    assert.equal(withRef.reference?.entity, "00123");
    const same = await ensureReference(base, fake.provider, { tenantId: A.id, attemptId: first.attempt.id, description: "Subscricao VN INVOICE" });
    assert.deepEqual(same.reference, withRef.reference);
    assert.equal(fake.created(), 1, "a segunda chamada não cria outra cobrança");
    assert.equal((await pendingAttempt(base, A.id, orderId))?.reference?.number, withRef.reference?.number);
    assert.equal(await pendingAttempt(base, B.id, orderId), null);

    assert.equal(await cancelOrder(base, A.id, orderId), ORDER_HAS_REFERENCE, "com referência gerada, o cliente pode pagar a qualquer momento");
    assert.equal((await base.subscriptionOrder.findUniqueOrThrow({ where: { id: orderId } })).status, "pending");
  });

  test("widget sem cobrança: cancelar o pedido fecha a tentativa como expirada", async () => {
    const A = await company("widget-cancelar");
    const orderId = await order(A.id);
    const opened = await openAttempt(base, { tenantId: A.id, orderId, userId: owner, channel: "widget" });
    assert.ok(opened.ok);
    assert.equal(await cancelOrder(base, A.id, orderId), true);
    const row = await base.paymentAttempt.findUniqueOrThrow({ where: { id: opened.attempt.id } });
    assert.equal(row.status, "expired");
    assert.ok(row.closedAt);
  });

  test("pago: duas reconsultas ao mesmo tempo activam uma vez; o trial acaba no pagamento; repetir não estende nada", async () => {
    const A = await company("pago");
    const fake = fakeProvider();
    const orderId = await order(A.id);
    const attempt = await referenceAttempt(A.id, orderId, fake);

    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit }), "pending", "ainda não pago: nada muda");
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } })).status, "trialing");

    fake.settleCharge(attempt.merchantTransactionId, { state: "paid", feeAmount: "120.00" });
    const paidAt = new Date();
    const outcomes = await Promise.all([
      settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, now: () => paidAt }),
      settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, now: () => paidAt }),
    ]);
    assert.deepEqual(outcomes.sort(), ["already_paid", "paid"]);

    const contracts = await base.subscriptionContract.findMany({ where: { tenantId: A.id } });
    assert.equal(contracts.length, 1);
    const [contract] = contracts;
    assert.equal(contract.paymentId, attempt.id);
    assert.equal(contract.paidAmount.toFixed(2), "24000.00");
    assert.equal(contract.startsAt.getTime(), paidAt.getTime(), "compra no trial começa no pagamento");
    const sub = await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } });
    assert.equal(sub.status, "active");
    assert.equal(sub.currentContractId, contract.id);
    assert.equal(sub.periodEndsAt?.getTime(), contract.endsAt.getTime());
    assert.equal(sub.trialEndsAt.getTime(), paidAt.getTime());
    assert.equal((await base.subscriptionOrder.findUniqueOrThrow({ where: { id: orderId } })).status, "paid");
    const row = await base.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    assert.equal(row.status, "paid");
    assert.equal(row.feeAmount?.toFixed(2), "120.00");

    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, now: () => new Date(paidAt.getTime() + DAY) }), "already_paid");
    assert.equal(await base.subscriptionContract.count({ where: { tenantId: A.id } }), 1);
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } })).periodEndsAt?.getTime(), contract.endsAt.getTime());
    const mine = audits.filter((a) => a.tenantId === A.id).map((a) => a.action);
    assert.deepEqual(mine.sort(), ["payment.confirmed", "subscription.activated"]);
  });

  test("pagamento recebido: um email por pagamento, só aos proprietários, mesmo com duas confirmações ao mesmo tempo", async () => {
    const A = await company("recebido");
    // Proprietário e administrador: só o proprietário recebe (decisão do responsável, 03/12/2026).
    const admin = `user-admin-${run}`;
    await base.user.create({ data: { id: admin, name: "Admin", email: `delivered+admin-${run}@resend.dev`, emailVerified: true } });
    await base.member.create({ data: { id: `member-owner-${run}`, organizationId: A.id, userId: owner, role: "owner", createdAt: new Date() } });
    await base.member.create({ data: { id: `member-admin-${run}`, organizationId: A.id, userId: admin, role: "admin", createdAt: new Date() } });
    const fake = fakeProvider();
    const orderId = await order(A.id, "START", "MONTHLY");
    const attempt = await referenceAttempt(A.id, orderId, fake);

    const sent: { kind: string; to: string; subject: string; text: string }[] = [];
    const notices: AuditEntry[] = [];
    const notify = createPaymentReceivedNotifier(base, {
      enqueue: async (kind, m) => void sent.push({ kind, to: m.to, subject: m.subject, text: m.text }),
      audit: async (e) => void notices.push(e),
      subscriptionUrl: "http://localhost:3000/app/subscription",
      formatAmount: (amount) => `${amount} Kz`,
    });
    const calls: string[] = [];
    const onPaid = async (paid: Parameters<typeof notify>[0]) => {
      calls.push(paid.attemptId);
      return notify(paid);
    };

    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, onPaid }), "pending");
    assert.equal(sent.length, 0, "por pagar: nenhum email");

    fake.settleCharge(attempt.merchantTransactionId, { state: "paid" });
    const outcomes = await Promise.all([
      settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, onPaid }),
      settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, onPaid }),
    ]);
    assert.deepEqual(outcomes.sort(), ["already_paid", "paid"]);
    assert.deepEqual(calls, [attempt.id], "o aviso só se pede na confirmação");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].kind, "subscription");
    assert.equal(sent[0].to, `delivered+payments-${run}@resend.dev`);
    assert.equal(sent[0].subject, "Pagamento recebido: plano Start de Empresa recebido activo");
    assert.match(sent[0].text, /Recebemos o pagamento de 6500\.00 Kz de Empresa recebido no VN INVOICE/);
    assert.match(sent[0].text, new RegExp(`entidade 00123, referência ${attempt.reference!.number}\\.`));
    assert.match(sent[0].text, /Este email confirma o pagamento e não substitui a factura\./);
    assert.deepEqual(notices.map((n) => n.metadata), [{ kind: "payment_received", recipients: 1 }]);

    // Pedido repetido (outra volta, ou a equipa a reconsultar): a chave única não deixa enviar outra vez.
    const contract = await base.subscriptionContract.findFirstOrThrow({ where: { tenantId: A.id } });
    const again = await notify({ tenantId: A.id, attemptId: attempt.id, contractId: contract.id, amount: "6500.00", paidAt: new Date(), startsAt: contract.startsAt, endsAt: contract.endsAt, reference: null });
    assert.equal(again, "skipped");
    assert.equal(sent.length, 1);
  });

  test("o aviso falhar não desfaz a confirmação", async () => {
    const A = await company("aviso-falha");
    const fake = fakeProvider();
    const orderId = await order(A.id, "START", "MONTHLY");
    const attempt = await referenceAttempt(A.id, orderId, fake);
    fake.settleCharge(attempt.merchantTransactionId, { state: "paid" });
    const outcome = await settleAttempt(base, fake.provider, { attemptId: attempt.id }, {
      audit,
      onPaid: async () => {
        throw new Error("fila de emails em baixo");
      },
    });
    assert.equal(outcome, "paid");
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } })).status, "active");
  });

  test("valor diferente do pedido: revisão, sem contrato", async () => {
    const A = await company("valor");
    const fake = fakeProvider();
    const orderId = await order(A.id);
    const attempt = await referenceAttempt(A.id, orderId, fake);
    fake.settleCharge(attempt.merchantTransactionId, { state: "paid", amount: "100.00" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit }), "discrepancy");
    const row = await base.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
    assert.equal(row.status, "discrepancy");
    assert.equal(row.discrepancyReason, "amount_mismatch");
    assert.equal(await base.subscriptionContract.count({ where: { tenantId: A.id } }), 0);
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } })).status, "trialing");
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit }), "closed", "revisão é da equipa, não de outra consulta");
  });

  test("pista forjada no webhook: cobrança de outro pedido ou inexistente é ignorada e a tentativa continua por pagar", async () => {
    const A = await company("pista-a");
    const B = await company("pista-b");
    const fake = fakeProvider();
    const attemptA = await referenceAttempt(A.id, await order(A.id), fake);
    const openedB = await openAttempt(base, { tenantId: B.id, orderId: await order(B.id), userId: owner, channel: "widget" });
    assert.ok(openedB.ok);
    fake.watch(openedB.attempt.merchantTransactionId);

    // A cobrança paga de A não pode pagar o pedido de B.
    const paidA = fake.settleCharge(attemptA.merchantTransactionId, { state: "paid" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: openedB.attempt.id, chargeIdHint: paidA.providerChargeId }, { audit }), "pending");
    const forged = randomUUID();
    fake.missing(forged);
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: openedB.attempt.id, chargeIdHint: forged }, { audit }), "pending");
    const rowB = await base.paymentAttempt.findUniqueOrThrow({ where: { id: openedB.attempt.id } });
    assert.equal(rowB.status, "pending");
    assert.equal(rowB.providerChargeId, null, "nada da pista ficou gravado");
    assert.equal(await base.subscriptionContract.count({ where: { tenantId: B.id } }), 0);

    // O widget de B pagou de facto: a procura pelo nosso identificador encontra e activa.
    fake.settleCharge(openedB.attempt.merchantTransactionId, { state: "paid", amount: "24000.00" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: openedB.attempt.id, chargeIdHint: forged }, { audit }), "paid");
  });

  test("72 horas: confirmado na margem depois do prazo activa; depois da margem vai para revisão", async () => {
    // Pago no último minuto, confirmado 5 minutos depois do prazo: a AppyPay só aceita dentro da validade.
    const A = await company("margem");
    const fake = fakeProvider();
    const placedAt = new Date();
    const orderA = await order(A.id, "PRO", "QUARTERLY", placedAt);
    const expiresA = (await base.subscriptionOrder.findUniqueOrThrow({ where: { id: orderA } })).expiresAt;
    assert.equal(expiresA.getTime(), placedAt.getTime() + 72 * HOUR);
    const attemptA = await referenceAttempt(A.id, orderA, fake);
    // Durante a margem o pedido com referência ainda não expira (nem pela tarefa, nem por um pedido novo).
    const inGrace = new Date(expiresA.getTime() + 5 * 60_000);
    assert.deepEqual(await expireOrders(base, inGrace, A.id), []);
    assert.deepEqual(await placeOrder(base, A.id, owner, { planCode: "PRO", duration: "ANNUAL" }, inGrace), { ok: false, error: ORDER_MESSAGES.confirmingPrevious });
    fake.settleCharge(attemptA.merchantTransactionId, { state: "paid" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attemptA.id }, { audit, now: () => inGrace }), "paid");
    const contract = await base.subscriptionContract.findUniqueOrThrow({ where: { paymentId: attemptA.id } });
    assert.equal(contract.startsAt.getTime(), inGrace.getTime(), "começa quando a confirmação chegou");

    // Confirmado depois da margem: já não se sabe se foi a tempo; revisão, sem contrato.
    const B = await company("expirou");
    const orderB = await order(B.id);
    const attemptB = await referenceAttempt(B.id, orderB, fake);
    fake.settleCharge(attemptB.merchantTransactionId, { state: "paid" });
    const late = () => new Date(Date.now() + 72 * HOUR + 16 * 60_000);
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attemptB.id }, { audit, now: late }), "discrepancy");
    const row = await base.paymentAttempt.findUniqueOrThrow({ where: { id: attemptB.id } });
    assert.equal(row.discrepancyReason, "order_not_payable");
    assert.equal(await base.subscriptionContract.count({ where: { tenantId: B.id } }), 0);
  });

  test("falhou e depois aparece paga: revisão; a reconsulta fecha como expiradas as do pedido que passou do prazo", async () => {
    const A = await company("falhou");
    const fake = fakeProvider();
    const failed = await referenceAttempt(A.id, await order(A.id), fake);
    fake.settleCharge(failed.merchantTransactionId, { state: "failed" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: failed.id }, { audit }), "failed");
    fake.settleCharge(failed.merchantTransactionId, { state: "paid" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: failed.id }, { audit }), "discrepancy");
    assert.equal((await base.paymentAttempt.findUniqueOrThrow({ where: { id: failed.id } })).discrepancyReason, "order_not_payable");

    const C = await company("reconsulta");
    const stale = await referenceAttempt(C.id, await order(C.id), fake);
    // Dentro da margem continua por pagar (ainda pode chegar a confirmação); depois dela, expira.
    const inGrace = () => new Date(Date.now() + 72 * HOUR + 5 * 60_000);
    await reconsultAttempts(base, fake.provider, { audit, now: inGrace, batch: 100_000 });
    assert.equal((await base.paymentAttempt.findUniqueOrThrow({ where: { id: stale.id } })).status, "pending");
    const later = () => new Date(Date.now() + 72 * HOUR + 16 * 60_000);
    await reconsultAttempts(base, fake.provider, { audit, now: later, batch: 100_000 });
    const row = await base.paymentAttempt.findUniqueOrThrow({ where: { id: stale.id } });
    assert.equal(row.status, "expired");
    assert.ok(audits.some((a) => a.action === "payment.expired" && a.targetId === stale.id));
  });

  test("referência expirada na EasyPay (Expired): fecha como expirada, sem revisão, e o pedido aberto aceita outra", async () => {
    const A = await company("ref-expirada");
    const fake = fakeProvider();
    const orderId = await order(A.id);
    const first = await referenceAttempt(A.id, orderId, fake);
    fake.settleCharge(first.merchantTransactionId, { state: "expired" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: first.id }, { audit }), "expired");
    const row = await base.paymentAttempt.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(row.status, "expired");
    assert.equal(row.discrepancyReason, null, "não vai para revisão");
    assert.ok(row.closedAt);
    assert.ok(audits.some((a) => a.action === "payment.expired" && a.targetId === first.id));
    // Repetido (o webhook chega e a reconsulta também): não muda nada nem audita outra vez.
    const before = audits.filter((a) => a.targetId === first.id).length;
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: first.id }, { audit }), "expired");
    assert.equal(audits.filter((a) => a.targetId === first.id).length, before);
    // O pedido continua por pagar: abre-se outra tentativa, com outro identificador.
    const again = await openAttempt(base, { tenantId: A.id, orderId, userId: owner, channel: "reference" });
    assert.ok(again.ok && again.created, JSON.stringify(again));
    assert.notEqual(again.attempt.merchantTransactionId, first.merchantTransactionId);
    // Paga depois de expirar: revisão (o mesmo caminho das falhadas).
    fake.settleCharge(first.merchantTransactionId, { state: "paid" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: first.id }, { audit }), "discrepancy");
  });

  test("renovação paga antes do fim: o contrato novo começa no fim do actual e só então passa a estar em vigor", async () => {
    const A = await company("renovar");
    const fake = fakeProvider();
    const now = new Date();
    const startsAt = new Date(now.getTime() - 364 * DAY);
    const current = await base.subscriptionContract.create({
      data: {
        tenantId: A.id,
        planVersionId: A.versions.PRO,
        duration: "ANNUAL",
        baseAmount: "86400",
        paidAmount: "86400",
        limitsSnapshot: { users: 4, documentsPerMonth: 200 },
        featuresSnapshot: [],
        startsAt,
        endsAt: new Date(startsAt.getTime() + 365 * DAY),
        paymentId: `pay-${randomUUID()}`,
      },
    });
    await base.subscription.update({ where: { tenantId: A.id }, data: { status: "active", currentContractId: current.id, periodEndsAt: current.endsAt } });

    const orderId = await order(A.id, "START", "MONTHLY", now);
    assert.equal((await base.subscriptionOrder.findUniqueOrThrow({ where: { id: orderId } })).kind, "renewal");
    const attempt = await referenceAttempt(A.id, orderId, fake);
    fake.settleCharge(attempt.merchantTransactionId, { state: "paid" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit, now: () => now }), "paid");

    const next = await base.subscriptionContract.findUniqueOrThrow({ where: { paymentId: attempt.id } });
    assert.equal(next.startsAt.getTime(), current.endsAt.getTime());
    let sub = await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } });
    assert.equal(sub.currentContractId, current.id, "até ao fim, continua o contrato pago antes");
    assert.equal(sub.periodEndsAt?.getTime(), next.endsAt.getTime());

    await switchStartedContracts(base, now);
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } })).currentContractId, current.id);
    const whenStarted = new Date(current.endsAt.getTime() + HOUR);
    await Promise.all([switchStartedContracts(base, whenStarted), switchStartedContracts(base, whenStarted)]);
    sub = await base.subscription.findUniqueOrThrow({ where: { tenantId: A.id } });
    assert.equal(sub.currentContractId, next.id);
  });

  test("webhook: fica registado com a empresa da tentativa; desconhecido fica sem empresa", async () => {
    const A = await company("webhook");
    const opened = await openAttempt(base, { tenantId: A.id, orderId: await order(A.id), userId: owner, channel: "widget" });
    assert.ok(opened.ok);
    const body = {
      id: randomUUID(),
      merchantTransactionId: opened.attempt.merchantTransactionId,
      amount: 24000,
      responseStatus: { successful: true, status: "Success", code: 100, source: "GPO" },
    };
    const notice = parseWebhook(body);
    assert.ok(notice);
    assert.deepEqual(await recordWebhook(base, notice), { attemptId: opened.attempt.id, tenantId: A.id });
    const stranger = parseWebhook({ ...body, merchantTransactionId: `X${run}`.slice(0, 15) });
    assert.ok(stranger);
    assert.deepEqual(await recordWebhook(base, stranger), { attemptId: null, tenantId: null });
    assert.deepEqual(await recordWebhook(base, notice), { attemptId: null, tenantId: A.id }, "o mesmo aviso repetido não volta a consultar a API");
    const events = await base.paymentEvent.findMany({ where: { providerChargeId: body.id } });
    assert.equal(events.length, 2, "nem fica guardado outra vez");
    assert.equal(events.find((e) => e.tenantId === A.id)?.status, "Success");
    assert.equal((await base.paymentAttempt.findUniqueOrThrow({ where: { id: opened.attempt.id } })).status, "pending", "o webhook sozinho não paga nada");
  });

  test("a base protege: tentativas sem apagar nem voltar atrás, dados do fornecedor escritos uma vez, eventos só de acrescentar", async () => {
    const A = await company("protege");
    const fake = fakeProvider();
    const orderId = await order(A.id);
    const attempt = await referenceAttempt(A.id, orderId, fake);

    await rejectsWith(base.paymentAttempt.update({ where: { id: attempt.id }, data: { amount: "1.00" } }), "42501");
    await rejectsWith(base.paymentAttempt.update({ where: { id: attempt.id }, data: { referenceNumber: "999999999" } }), "42501");
    await rejectsWith(base.paymentAttempt.delete({ where: { id: attempt.id } }), "42501");
    await rejectsWith(
      base.paymentAttempt.create({ data: { tenantId: A.id, orderId, channel: "reference", merchantTransactionId: `D${run}`.slice(0, 15), amount: "24000", createdBy: owner } }),
      "23505",
    );

    fake.settleCharge(attempt.merchantTransactionId, { state: "paid" });
    assert.equal(await settleAttempt(base, fake.provider, { attemptId: attempt.id }, { audit }), "paid");
    await rejectsWith(base.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "pending", closedAt: null } }), "42501");
    await rejectsWith(base.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "failed" } }), "42501");

    const event = await base.paymentEvent.create({
      data: { merchantTransactionId: attempt.merchantTransactionId, providerChargeId: randomUUID(), status: "Success", amount: "24000", summary: {}, tenantId: A.id },
    });
    await rejectsWith(base.paymentEvent.update({ where: { id: event.id }, data: { status: "Failed" } }), "42501");
    await rejectsWith(base.paymentEvent.delete({ where: { id: event.id } }), "42501");
  });
});
