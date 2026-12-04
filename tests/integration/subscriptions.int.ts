// Planos, subscrições e quotas na base de testes (doc. 04, doc. 07 Fase 4, doc. 08): catálogo igual ao decidido,
// versões e contratos imutáveis, trial que não reinicia, um trial por NIF, quota na fronteira exacta e com
// emissões ao mesmo tempo, emissão recusada com a subscrição expirada (D-20), tarefa agendada idempotente.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import type { AuditEntry } from "../../src/modules/audit/domain/audit-entry.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import { issueDocument, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { documentColumns, writeDocument, Refused } from "../../src/modules/documents/repository.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import type { InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { loadCatalog } from "../../src/modules/plans/catalog-store.ts";
import { validateCatalog } from "../../src/modules/plans/domain/catalog.ts";
import { TRIAL_DAYS } from "../../src/modules/plans/config/trial.ts";
import { SUBSCRIPTION_EXPIRED } from "../../src/modules/subscriptions/domain/messages.ts";
import { NOTICE_MESSAGES, type NoticeKind, type NoticeMessage } from "../../src/modules/subscriptions/domain/notice-messages.ts";
import { createSubscriptionScheduler } from "../../src/modules/subscriptions/scheduler.ts";
import { claimTrialTaxId, consumeDocumentQuota, documentsIssuedIn, ensureSubscription, loadEntitlements, trialLimitsFromDb } from "../../src/modules/subscriptions/store.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { DRAFT_PLAN_CATALOG } from "../support/catalog-v1.ts";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;
const TODAY = "2026-11-03";
const NOW = "2026-11-03T10:00:00.000Z";

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

const proforma = (): InvoiceDraft =>
  ({ documentType: "proforma", issueDate: TODAY, dueDate: TODAY, customer: null, lines: [], notes: "" }) as unknown as InvoiceDraft;
const editorTotals = (d: StoredDocument) => calculateDocument(d.draft.lines.map(toLineInput), documentTaxRates(d.draft.issueDate, d.draft.issueDate));

describe("planos, subscrições e quotas", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const run = randomUUID().slice(0, 8);
  const nif = () => `5${randomInt(100_000_000, 1_000_000_000)}`;

  async function company(label: string, createdAt = new Date()) {
    const id = `subs-${label}-${run}`;
    await base.organization.create({ data: { id, name: `Empresa ${label}`, slug: id, createdAt } });
    return id;
  }

  before(() => {
    base = createPrismaClient(url!);
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("o catálogo na base é o decidido (D-01, D-02), válido e ainda por publicar (D-04)", async () => {
    const catalog = await loadCatalog(base);
    assert.deepEqual(validateCatalog(catalog), []);
    assert.equal(catalog.status, "draft");
    const norm = (c: typeof catalog) =>
      c.plans.map((p) => ({ code: p.code, name: p.name, limits: p.limits, prices: Object.fromEntries(Object.entries(p.prices).map(([d, v]) => [d, new Decimal(v!).toFixed(2)])) }));
    assert.deepEqual(norm(catalog), norm(DRAFT_PLAN_CATALOG));
    assert.deepEqual(await trialLimitsFromDb(base), { users: 4, documentsPerMonth: 200 });
  });

  test("versão de plano: o rascunho muda; publicada, nem limites nem preços mudam, e só passa a retirada", async () => {
    const version = 1000 + randomInt(1, 1_000_000);
    const v = await base.planVersion.create({ data: { planCode: "START", version, limits: { users: 1, documentsPerMonth: 5 } } });
    await base.planPrice.create({ data: { planVersionId: v.id, duration: "MONTHLY", amount: "6500" } });
    await rejectsWith(base.planPrice.create({ data: { planVersionId: v.id, duration: "QUARTERLY", amount: "1" } }), "23514");
    await base.planVersion.update({ where: { id: v.id }, data: { status: "published", publishedAt: new Date(), publishedBy: "teste" } });
    try {
      await rejectsWith(base.planVersion.update({ where: { id: v.id }, data: { limits: { users: 9, documentsPerMonth: 999 } } }), "42501");
      await rejectsWith(base.planPrice.update({ where: { planVersionId_duration: { planVersionId: v.id, duration: "MONTHLY" } }, data: { amount: "1" } }), "42501");
      await rejectsWith(base.planVersion.delete({ where: { id: v.id } }), "42501");
    } finally {
      await base.planVersion.update({ where: { id: v.id }, data: { status: "retired" } });
    }
    await rejectsWith(base.planVersion.update({ where: { id: v.id }, data: { status: "published" } }), "42501");
    // A retirada já não entra no catálogo.
    assert.ok((await loadCatalog(base)).plans.every((p) => p.code !== "START" || p.prices.MONTHLY !== undefined));
  });

  test("a subscrição nasce com o trial de 30 dias a contar da criação da empresa e não reinicia", async () => {
    const created = new Date(Date.now() - 5 * DAY);
    const A = await company("trial", created);
    assert.equal(await ensureSubscription(base, A), true);
    assert.equal(await ensureSubscription(base, A), false, "segunda vez não cria nem reinicia");
    const sub = await base.subscription.findUniqueOrThrow({ where: { tenantId: A } });
    assert.equal(sub.status, "trialing");
    assert.equal(sub.trialStartedAt.getTime(), created.getTime());
    assert.equal(sub.trialEndsAt.getTime() - created.getTime(), TRIAL_DAYS * DAY);

    await rejectsWith(base.subscription.update({ where: { tenantId: A }, data: { trialStartedAt: new Date() } }), "42501");
    await rejectsWith(base.subscription.update({ where: { tenantId: A }, data: { trialEndsAt: new Date(sub.trialEndsAt.getTime() + DAY) } }), "42501");
    await rejectsWith(base.subscription.create({ data: { tenantId: A, status: "trialing", trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 30 * DAY) } }), "23505");
    const e = await loadEntitlements(base, A);
    assert.equal(e.status, "trialing");
    assert.equal(e.daysLeft, 25);
    assert.deepEqual(e.limits, { users: 4, documentsPerMonth: 200 });
  });

  test("um trial por NIF (D-08): a segunda empresa com o mesmo NIF fica sem trial; a primeira não muda", async () => {
    const A = await company("nif-a");
    const B = await company("nif-b");
    await ensureSubscription(base, A);
    const taxId = nif();
    assert.equal(await claimTrialTaxId(base, A, ` ${taxId} `), false);
    assert.equal(await claimTrialTaxId(base, A, taxId), false, "o mesmo NIF na mesma empresa não muda nada");
    const before = new Date();
    assert.equal(await claimTrialTaxId(base, B, taxId), true);
    const b = await base.subscription.findUniqueOrThrow({ where: { tenantId: B } });
    assert.equal(b.status, "expired");
    assert.ok(b.trialEndsAt <= new Date() && b.trialEndsAt >= new Date(before.getTime() - 1000));
    assert.equal((await loadEntitlements(base, B)).access.operate, false);
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A } })).status, "trialing");
    // Uma segunda tentativa não volta a mexer.
    assert.equal(await claimTrialTaxId(base, B, taxId), false);
  });

  test("quota na fronteira exacta: N passa, N+1 falha; uma transacção desfeita devolve o lugar", async () => {
    const A = await company("quota");
    const month = "2026-11";
    for (let i = 1; i <= 3; i++) assert.equal(await base.$transaction((tx) => consumeDocumentQuota(tx, A, month, 3)), true, `documento ${i}`);
    assert.equal(await base.$transaction((tx) => consumeDocumentQuota(tx, A, month, 3)), false, "documento 4");
    assert.equal(await documentsIssuedIn(base, A, month), 3);
    // Mês seguinte recomeça.
    assert.equal(await base.$transaction((tx) => consumeDocumentQuota(tx, A, "2026-12", 3)), true);
    await assert.rejects(
      base.$transaction(async (tx) => {
        assert.equal(await consumeDocumentQuota(tx, A, "2026-12", 3), true);
        throw new Error("a gravação do documento falhou");
      }),
    );
    assert.equal(await documentsIssuedIn(base, A, "2026-12"), 1);
  });

  test("12 emissões ao mesmo tempo com 5 lugares: passam exactamente 5", async () => {
    const A = await company("corrida");
    const results = await Promise.all(Array.from({ length: 12 }, () => base.$transaction((tx) => consumeDocumentQuota(tx, A, "2027-01", 5))));
    assert.equal(results.filter(Boolean).length, 5);
    assert.equal(await documentsIssuedIn(base, A, "2027-01"), 5);
  });

  test("conta pausada (D-20): nem emissão, nem rascunho novo, nem anulação passam no servidor, e nada é gasto", async () => {
    const expired = await company("expirada", new Date(Date.now() - 40 * DAY));
    const open = await company("aberta");
    for (const id of [expired, open]) {
      const taxId = nif();
      await scopedToTenant(base, id).companyProfile.create({
        data: {
          tenantId: id,
          name: id,
          taxId,
          data: { ...EMPTY_COMPANY, name: "Empresa", taxId, vatRegime: "general", address: "Rua 1", province: "Luanda", municipality: "Luanda", phone: "+244 900 000 000" } as never,
        },
      });
    }
    async function tryIssue(tenantId: string) {
      const db = scopedToTenant(base, tenantId);
      const d = newDocument(`doc-${randomUUID()}`, proforma(), NOW);
      await db.document.create({ data: { tenantId, id: d.id, ...documentColumns(d) } });
      const profile = await db.companyProfile.findFirstOrThrow();
      const r = issueDocument(d, { all: [], today: TODAY, now: NOW, companyErrors: [], company: companySnapshot(profile.data as never), totals: editorTotals(d) });
      assert.ok(r.ok);
      const writer = { tenantId, userId: "user-ana", userName: "Ana Teste", can: () => true, entitlements: await loadEntitlements(base, tenantId) };
      return db.$transaction((tx) => writeDocument(tx, writer, r.value, TODAY));
    }
    await assert.rejects(tryIssue(expired), (e) => e instanceof Refused && e.message === SUBSCRIPTION_EXPIRED);
    assert.equal(await scopedToTenant(base, expired).document.count({ where: { status: "issued" } }), 0);
    // Pausada, nada muda: nem um rascunho novo nem a anulação de um documento já emitido.
    const pausedWriter = { tenantId: expired, userId: "user-ana", userName: "Ana Teste", can: () => true, entitlements: await loadEntitlements(base, expired) };
    const fresh = newDocument(`doc-${randomUUID()}`, proforma(), NOW);
    await assert.rejects(scopedToTenant(base, expired).$transaction((tx) => writeDocument(tx, pausedWriter, fresh, TODAY)), (e) => e instanceof Refused && e.message === SUBSCRIPTION_EXPIRED);
    const issued = await tryIssue(open);
    assert.equal(issued.status, "issued");
    // O documento emitido enquanto a conta funcionava também não se anula depois de pausar.
    await base.$executeRaw`UPDATE "subscriptions" SET "trial_ends_at" = "trial_started_at" WHERE "tenant_id" = ${open}`;
    const nowPaused = { tenantId: open, userId: "user-ana", userName: "Ana Teste", can: () => true, entitlements: await loadEntitlements(base, open) };
    const cancelled: StoredDocument = { ...issued, status: "cancelled" };
    await assert.rejects(scopedToTenant(base, open).$transaction((tx) => writeDocument(tx, nowPaused, cancelled, TODAY)), (e) => e instanceof Refused && e.message === SUBSCRIPTION_EXPIRED);
    assert.equal((await scopedToTenant(base, open).document.findFirstOrThrow({ where: { id: issued.id } })).status, "issued");
    // A pró-forma não conta para a quota (D-03).
    assert.equal(await documentsIssuedIn(base, open, "2026-11"), 0);
  });

  test("contratos: só se acrescentam, com valores coerentes e um por pagamento", async () => {
    const A = await company("contrato");
    const pro = (await loadCatalog(base)).plans.find((p) => p.code === "PRO")!;
    const versionId = (await base.planVersion.findFirstOrThrow({ where: { planCode: "PRO", status: { not: "retired" } }, orderBy: { version: "desc" } })).id;
    const data = {
      tenantId: A,
      planVersionId: versionId,
      duration: "QUARTERLY",
      baseAmount: pro.prices.QUARTERLY!,
      paidAmount: pro.prices.QUARTERLY!,
      limitsSnapshot: pro.limits!,
      featuresSnapshot: [],
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 90 * DAY),
      paymentId: `pay-${randomUUID()}`,
    };
    const c = await scopedToTenant(base, A).subscriptionContract.create({ data });
    await rejectsWith(base.subscriptionContract.update({ where: { id: c.id }, data: { paidAmount: "1", baseAmount: "1" } }), "42501");
    await rejectsWith(base.subscriptionContract.delete({ where: { id: c.id } }), "42501");
    await rejectsWith(base.subscriptionContract.create({ data: { ...data } }), "23505");
    await rejectsWith(base.subscriptionContract.create({ data: { ...data, paymentId: `pay-${randomUUID()}`, paidAmount: "1" } }), "23514");
  });

  test("isolamento: as subscrições, os contratos e a quota de A não se vêem nem se mudam a partir de B", async () => {
    const A = await company("iso-a");
    const B = await company("iso-b");
    await ensureSubscription(base, A);
    await ensureSubscription(base, B);
    await base.$transaction((tx) => consumeDocumentQuota(tx, A, "2026-11", 10));
    const b = scopedToTenant(base, B);
    assert.equal(await b.usageCounter.count({ where: { tenantId: undefined } }), 0);
    assert.deepEqual((await b.subscription.findMany()).map((s) => s.tenantId), [B]);
    // Pedir explicitamente a empresa A a partir de B é recusado, para ler e para mudar.
    await assert.rejects(b.subscription.findUnique({ where: { tenantId: A } }), /tenantId diferente/);
    await assert.rejects(b.subscription.updateMany({ where: { tenantId: A }, data: { status: "active" } }), /tenantId diferente/);
    await assert.rejects(b.usageCounter.findMany({ where: { tenantId: A } }), /tenantId diferente/);
    assert.equal(await b.subscriptionContract.count(), 0);
    assert.equal((await b.usageCounter.deleteMany({})).count, 0);
    assert.equal(await documentsIssuedIn(base, A, "2026-11"), 1);
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A } })).status, "trialing");
  });

  test("tarefa agendada: expira o trial passado uma vez, avisa só com textos aprovados e nunca duas vezes", async () => {
    const A = await company("tarefa", new Date(Date.now() - 31 * DAY));
    await ensureSubscription(base, A);
    const userId = `user-${run}`;
    await base.user.create({ data: { id: userId, name: "Dono", email: `delivered+subs-${run}@resend.dev`, emailVerified: true } });
    await base.member.create({ data: { id: `member-${run}`, organizationId: A, userId, role: "owner", createdAt: new Date() } });

    const audits: AuditEntry[] = [];
    const sent: { kind: string; to: string; subject: string }[] = [];
    const deps = {
      enqueue: async (kind: string, m: { to: string; subject: string }) => {
        sent.push({ kind, to: m.to, subject: m.subject });
      },
      audit: async (e: AuditEntry) => {
        audits.push(e);
      },
      subscriptionUrl: "http://localhost:3000/app/subscription",
    };
    // Os textos reais estão aprovados (05/12/2026); aqui confirma-se que um texto por aprovar nunca sai.
    const unapprovedMessages = Object.fromEntries(
      Object.entries(NOTICE_MESSAGES).map(([k, m]) => [k, { ...m, approved: false }]),
    ) as Record<NoticeKind, NoticeMessage>;
    const unapproved = createSubscriptionScheduler(base, { ...deps, messages: unapprovedMessages });
    await unapproved.tick();
    assert.equal((await base.subscription.findUniqueOrThrow({ where: { tenantId: A } })).status, "expired");
    assert.equal(audits.filter((a) => a.tenantId === A && a.action === "subscription.status_changed").length, 1);
    assert.deepEqual(audits.find((a) => a.tenantId === A)?.metadata, { from: "trialing", to: "expired", reason: "date" });
    // Textos por aprovar: nada sai e nada fica marcado como enviado.
    assert.equal(sent.filter((s) => s.to.includes(run)).length, 0);
    assert.equal(await base.subscriptionNotice.count({ where: { tenantId: A } }), 0);

    await unapproved.tick();
    assert.equal(audits.filter((a) => a.tenantId === A && a.action === "subscription.status_changed").length, 1, "a segunda volta não repete");

    const approvedMessages = Object.fromEntries(
      Object.entries(NOTICE_MESSAGES).map(([k, m]) => [k, { ...m, approved: true }]),
    ) as Record<NoticeKind, NoticeMessage>;
    const approved = createSubscriptionScheduler(base, { ...deps, messages: approvedMessages });
    await Promise.all([approved.tick(), approved.tick()]);
    await approved.tick();
    const mine = sent.filter((s) => s.to.includes(run));
    assert.equal(mine.length, 1, "um só aviso, mesmo com voltas ao mesmo tempo");
    assert.equal(mine[0].kind, "subscription");
    assert.equal(mine[0].subject, "A conta de Empresa tarefa está pausada");
    assert.deepEqual((await base.subscriptionNotice.findMany({ where: { tenantId: A } })).map((n) => n.kind), ["trial_ended"]);
  });

  test("renovação: aviso antes do fim do período pago, um por contrato, e o seguinte contrato volta a avisar", async () => {
    const A = await company("renova");
    await ensureSubscription(base, A);
    const userId = `user-renova-${run}`;
    await base.user.create({ data: { id: userId, name: "Dona", email: `delivered+renova-${run}@resend.dev`, emailVerified: true } });
    await base.member.create({ data: { id: `member-renova-${run}`, organizationId: A, userId, role: "owner", createdAt: new Date() } });
    const versionId = (await base.planVersion.findFirstOrThrow({ where: { planCode: "PRO", status: { not: "retired" } }, orderBy: { version: "desc" } })).id;
    // Contrato de teste criado directamente na base: na aplicação só a confirmação da EasyPay o cria (Fase 5).
    async function contract(endsInDays: number) {
      const c = await base.subscriptionContract.create({
        data: {
          tenantId: A,
          planVersionId: versionId,
          duration: "QUARTERLY",
          baseAmount: "24000",
          paidAmount: "24000",
          limitsSnapshot: { users: 4, documentsPerMonth: 200 },
          featuresSnapshot: [],
          startsAt: new Date(Date.now() - 80 * DAY),
          endsAt: new Date(Date.now() + endsInDays * DAY),
          paymentId: `pay-${randomUUID()}`,
        },
      });
      await base.subscription.update({ where: { tenantId: A }, data: { status: "active", currentContractId: c.id, periodEndsAt: c.endsAt } });
      return c.id;
    }
    const first = await contract(10);
    const sent: { to: string; subject: string }[] = [];
    const approved = Object.fromEntries(Object.entries(NOTICE_MESSAGES).map(([k, m]) => [k, { ...m, approved: true }])) as Record<NoticeKind, NoticeMessage>;
    const scheduler = createSubscriptionScheduler(base, {
      enqueue: async (_kind, m) => {
        sent.push({ to: m.to, subject: m.subject });
      },
      audit: async () => {},
      subscriptionUrl: "http://localhost:3000/app/subscription",
      messages: approved,
    });
    await scheduler.tick();
    await scheduler.tick();
    const mine = () => sent.filter((s) => s.to.includes(`renova-${run}`)).map((s) => s.subject);
    assert.deepEqual(mine(), ["A subscrição de Empresa renova termina daqui a 15 dias"]);
    assert.ok(await base.subscriptionNotice.findUnique({ where: { tenantId_kind: { tenantId: A, kind: `renewal_ends_in_15:${first}` } } }));
    // Novo contrato (renovação): os avisos recomeçam para ele.
    await contract(12);
    await scheduler.tick();
    assert.equal(mine().length, 2);
    const e = await loadEntitlements(base, A);
    assert.equal(e.renewalNoticeFrom, 15);
  });
});
