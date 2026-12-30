// Conciliação diária com a EasyPay na base de testes (doc. 03 §3.2, doc. 05 §9 regra 5). Fornecedor falso:
// nenhuma chamada à EasyPay. O que se prova: cada cobrança fica com o resultado certo, uma falha da API não
// pára a volta, nenhum pagamento muda de estado, há uma volta por dia e o registo não se altera nem se apaga.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import type { ProviderCharge } from "../../src/modules/payments/domain/provider.ts";
import { luandaDay } from "../../src/modules/payments/domain/reconcile.ts";
import { runDailyReconciliation } from "../../src/modules/payments/reconciliation-store.ts";
import { placeOrder } from "../../src/modules/subscriptions/orders-store.ts";
import { ensureSubscription } from "../../src/modules/subscriptions/store.ts";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}`);
    return true;
  });
}

describe("conciliação diária", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const run = randomUUID().slice(0, 8);
  const owner = `user-reconcile-${run}`;
  const tenantId = `reconcile-${run}`;
  // Um dia num futuro distante e só deste teste: a janela de 30 dias apanha só as tentativas criadas aqui.
  const now = new Date(Date.UTC(2200 + randomInt(0, 700), randomInt(0, 12), randomInt(1, 28), 12, 0, 0));

  before(async () => {
    base = createPrismaClient(url!);
    await base.user.create({ data: { id: owner, name: "Dono", email: `delivered+reconcile-${run}@resend.dev`, emailVerified: true } });
    await base.organization.create({ data: { id: tenantId, name: "Empresa conciliação", slug: tenantId, createdAt: new Date() } });
    await ensureSubscription(base, tenantId);
    const v = await base.planVersion.create({ data: { planCode: "START", version: 10_000 + randomInt(1, 1_000_000_000), tenantId, limits: { users: 1, documentsPerMonth: 20 } } });
    await base.planPrice.create({ data: { planVersionId: v.id, duration: "MONTHLY", amount: "6500" } });
    await base.planVersion.update({ where: { id: v.id }, data: { status: "published", publishedAt: new Date(), publishedBy: "test" } });
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("compara cada cobrança, continua depois de uma falha e não mexe nos pagamentos", async () => {
    const placed = await placeOrder(base, tenantId, owner, { planCode: "START", duration: "MONTHLY" }, new Date());
    assert.ok(placed.ok, JSON.stringify(placed));
    const createdAt = new Date(now.getTime() - DAY);
    const closedAt = createdAt;
    const mk = (suffix: string) => `RC${run}${suffix}`.replace(/[^A-Za-z0-9]/g, "").slice(0, 15);
    const rows = [
      { key: "paid", status: "paid", closedAt },
      { key: "late", status: "pending", closedAt: null },
      { key: "gone", status: "expired", closedAt },
      { key: "down", status: "failed", closedAt },
    ] as const;
    const ids: Record<string, { attemptId: string; chargeId: string; mtid: string }> = {};
    for (const [i, r] of rows.entries()) {
      const chargeId = randomUUID();
      const mtid = mk(String(i));
      const a = await base.paymentAttempt.create({
        data: { tenantId, orderId: placed.orderId, channel: "reference", merchantTransactionId: mtid, amount: "6500", status: r.status, closedAt: r.closedAt, providerChargeId: chargeId, referenceNumber: String(randomInt(100_000_000, 999_999_999)), createdBy: owner, createdAt },
      });
      ids[r.key] = { attemptId: a.id, chargeId, mtid };
    }
    const charge = (key: string, over: Partial<ProviderCharge>): ProviderCharge => ({
      providerChargeId: ids[key].chargeId,
      merchantTransactionId: ids[key].mtid,
      amount: "6500.00",
      currency: "AOA",
      state: "paid",
      reference: null,
      feeAmount: "65.00",
      ...over,
    });
    const answers = new Map<string, ProviderCharge | null | "error">([
      [ids.paid.chargeId, charge("paid", {})],
      [ids.late.chargeId, charge("late", {})], // paga na EasyPay, ainda por confirmar do nosso lado
      [ids.gone.chargeId, null],
      [ids.down.chargeId, "error"],
    ]);
    const provider = {
      name: "fake",
      async getCharge(id: string) {
        const answer = answers.get(id);
        if (answer === undefined || answer === "error") throw new Error("fake: sem resposta");
        return answer;
      },
    };

    const result = await runDailyReconciliation(base, provider, { now: () => now });
    assert.equal(result.outcome, "done");
    assert.ok(result.outcome === "done");
    assert.deepEqual({ checked: result.checked, differences: result.differences, notChecked: result.notChecked }, { checked: 3, differences: 2, notChecked: 1 });

    const items = await base.paymentReconciliationItem.findMany({ where: { runId: result.runId } });
    const by = (key: string) => items.find((i) => i.attemptId === ids[key].attemptId);
    assert.deepEqual([by("paid")?.result, by("paid")?.kind, by("paid")?.feeAmount?.toFixed(2)], ["match", null, "65.00"]);
    assert.deepEqual([by("late")?.result, by("late")?.kind], ["difference", "paid_not_recorded"]);
    assert.deepEqual([by("gone")?.result, by("gone")?.kind, by("gone")?.providerState], ["difference", "missing_at_provider", null]);
    assert.deepEqual([by("down")?.result, by("down")?.kind], ["not_checked", null]);
    assert.ok(items.every((i) => i.tenantId === tenantId));

    const after = await base.paymentAttempt.findUnique({ where: { id: ids.late.attemptId }, select: { status: true, closedAt: true } });
    assert.deepEqual(after, { status: "pending", closedAt: null }, "a conciliação não confirma pagamentos (D-06)");

    const runRow = await base.paymentReconciliationRun.findUniqueOrThrow({ where: { id: result.runId } });
    assert.deepEqual([runRow.day, runRow.status, runRow.error], [luandaDay(now), "done", "Error"], "o resumo do erro fica na volta, sem a mensagem");

    assert.deepEqual(await runDailyReconciliation(base, provider, { now: () => new Date(now.getTime() + 3_600_000) }), { outcome: "skipped" }, "uma volta por dia");
    assert.deepEqual(await runDailyReconciliation(base, provider, { now: () => now, force: true }), { outcome: "skipped" }, "nem à força: o dia é único na base");

    await rejectsWith(base.paymentReconciliationItem.update({ where: { id: by("late")!.id }, data: { result: "match" } }), "42501");
    await rejectsWith(base.paymentReconciliationItem.delete({ where: { id: by("late")!.id } }), "42501");
    await rejectsWith(base.paymentReconciliationRun.update({ where: { id: result.runId }, data: { differences: 0 } }), "42501");
    await rejectsWith(base.paymentReconciliationRun.delete({ where: { id: result.runId } }), "42501");
  });

  test("uma volta que falha não ocupa o dia: a seguinte tenta outra vez, até três falhas", async () => {
    const day = new Date(now.getTime() + DAY);
    const provider = { name: "fake", getCharge: async () => null };
    const broken = new Proxy(base, {
      get(target, prop, receiver) {
        if (prop === "paymentAttempt") return { findMany: async () => { throw new Error("base em baixo"); } };
        return Reflect.get(target, prop, receiver);
      },
    }) as PrismaClient;
    for (let i = 0; i < 3; i += 1) assert.equal((await runDailyReconciliation(broken, provider, { now: () => day })).outcome, "failed");
    assert.deepEqual(await runDailyReconciliation(base, provider, { now: () => day }), { outcome: "skipped" }, "à quarta falha, o dia fica para o histórico");
    const retried = await runDailyReconciliation(base, provider, { now: () => day, force: true });
    assert.equal(retried.outcome, "done", "uma volta à força ainda corre no dia das falhas");
    assert.deepEqual(await runDailyReconciliation(base, provider, { now: () => day, force: true }), { outcome: "skipped" }, "mas só uma concluída por dia");
  });
});
