// Publicar uma versão de plano no backoffice (doc. 03 §3.4, D-04 decidido a 05/11/2026): só um rascunho com
// preços, uma única vez, nunca por cima de uma versão mais recente, com auditoria na mesma transacção.
// As versões do teste usam números altos e saem retiradas (publicadas) ou apagadas (rascunhos), para o
// catálogo da base de testes continuar o da semente. npm run db:test:prepare && npm run test:integration.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { PUBLISH_MESSAGES, publishPlanVersion } from "../../src/modules/platform-admin/plan-publish.ts";
import { TEAM_MESSAGES } from "../../src/modules/platform-admin/domain/team.ts";

const url = process.env.TEST_DATABASE_URL;

describe("publicar versões de plano", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const created: string[] = [];
  const actorId = `teste-${randomUUID()}`;
  const audit = (targetId: string) => (entry: { reason: string; metadata: Record<string, unknown> }) => ({
    action: "plan_version.published",
    actorId,
    actorRole: "PLATFORM_ADMIN",
    targetType: "plan_version",
    targetId,
    reason: entry.reason,
    metadata: entry.metadata as object,
  });

  async function draft(planCode: "START" | "ESSENCIAL", version: number, withPrice: boolean) {
    const v = await base.planVersion.create({ data: { planCode, version, limits: { users: 1, documentsPerMonth: 5 } } });
    created.push(v.id);
    if (withPrice) {
      if (planCode === "START") await base.planPrice.create({ data: { planVersionId: v.id, duration: "MONTHLY", amount: "6500" } });
      else await base.planPrice.create({ data: { planVersionId: v.id, duration: "QUARTERLY", amount: "20000" } });
    }
    return v.id;
  }

  /** Acima de todas as versões que existam, para não depender do que outras execuções deixaram. */
  async function nextVersion(planCode: "START" | "ESSENCIAL") {
    const top = await base.planVersion.aggregate({ where: { planCode }, _max: { version: true } });
    return Math.max(2_000_000, (top._max.version ?? 0) + 1) + randomInt(1, 1000);
  }

  before(() => {
    base = createPrismaClient(url!);
  });

  after(async () => {
    // Publicadas só passam a retiradas; rascunhos apagam-se (o gatilho deixa).
    for (const id of created.reverse()) {
      const v = await base.planVersion.findUnique({ where: { id }, select: { status: true } });
      if (v?.status === "published") await base.planVersion.update({ where: { id }, data: { status: "retired" } });
      else if (v?.status === "draft") {
        await base.planPrice.deleteMany({ where: { planVersionId: id } });
        await base.planVersion.delete({ where: { id } });
      }
    }
    await base?.$disconnect();
  });

  test("sem motivo, sem preços ou com um identificador inválido, nada muda", async () => {
    const version = await nextVersion("START");
    const noPrice = await draft("START", version, false);
    assert.deepEqual(await publishPlanVersion(base, { id: noPrice, reason: "", actorId }, audit(noPrice)), { ok: false, error: TEAM_MESSAGES.reasonRequired });
    assert.deepEqual(await publishPlanVersion(base, { id: noPrice, reason: "Decidido pelo responsável", actorId }, audit(noPrice)), { ok: false, error: PUBLISH_MESSAGES.noPrices });
    assert.deepEqual(await publishPlanVersion(base, { id: "nao-existe", reason: "Decidido pelo responsável", actorId }, audit("x")), { ok: false, error: PUBLISH_MESSAGES.notFound });
    assert.equal((await base.planVersion.findUniqueOrThrow({ where: { id: noPrice } })).status, "draft");
  });

  test("publica um rascunho uma vez, com quem, quando e a auditoria; a segunda vez é recusada", async () => {
    const version = await nextVersion("START");
    const id = await draft("START", version, true);
    const now = new Date("2026-11-05T10:00:00Z");
    const reason = "Preços sem IVA decididos pelo responsável (D-04)";
    const result = await publishPlanVersion(base, { id, reason, actorId, now }, audit(id));
    assert.deepEqual(result, { ok: true, planCode: "START", version });

    const row = await base.planVersion.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "published");
    assert.equal(row.publishedBy, actorId);
    assert.equal(row.publishedAt?.toISOString(), now.toISOString());

    const log = await base.platformAuditLog.findFirstOrThrow({ where: { targetId: id, action: "plan_version.published" } });
    assert.equal(log.reason, reason);
    assert.equal(log.actorId, actorId);
    assert.deepEqual((log.metadata as { prices: unknown }).prices, [{ duration: "MONTHLY", amount: "6500.00" }]);

    assert.deepEqual(await publishPlanVersion(base, { id, reason, actorId }, audit(id)), { ok: false, error: PUBLISH_MESSAGES.notDraft });
    assert.equal(await base.platformAuditLog.count({ where: { targetId: id, action: "plan_version.published" } }), 1);
  });

  test("um rascunho mais antigo não se publica por cima de uma versão mais recente já publicada", async () => {
    const version = await nextVersion("ESSENCIAL");
    const older = await draft("ESSENCIAL", version, true);
    const newer = await draft("ESSENCIAL", version + 1, true);
    assert.equal((await publishPlanVersion(base, { id: newer, reason: "Versão nova decidida", actorId }, audit(newer))).ok, true);
    assert.deepEqual(await publishPlanVersion(base, { id: older, reason: "Versão antiga por engano", actorId }, audit(older)), { ok: false, error: PUBLISH_MESSAGES.newerPublished });
  });

  test("dois pedidos ao mesmo tempo publicam uma só vez", async () => {
    const version = await nextVersion("START");
    const id = await draft("START", version, true);
    const results = await Promise.all([1, 2].map(() => publishPlanVersion(base, { id, reason: "Publicação em simultâneo", actorId }, audit(id))));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(await base.platformAuditLog.count({ where: { targetId: id, action: "plan_version.published" } }), 1);
  });
});
