// Acesso assistido (D-07, doc. 03 §5) na base de testes. O que se prova: uma autorização de cada vez por
// empresa (mesmo com dois cliques ao mesmo tempo), 1 hora no máximo, terminar mais cedo só uma vez, a
// autorização de uma empresa não abre outra, e a base recusa apagar ou mudar o que ficou registado.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { ASSISTED_MESSAGES } from "../../src/modules/support/domain/assisted-access.ts";
import { activeGrant, assistedAccessHistory, grantAssistedAccess, revokeAssistedAccess } from "../../src/modules/support/assisted-access-store.ts";

const url = process.env.TEST_DATABASE_URL;
const HOUR = 3_600_000;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}`);
    return true;
  });
}

describe("acesso assistido", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const run = randomUUID().slice(0, 8);
  const owner = `user-assisted-${run}`;
  const A = `assisted-a-${run}`;
  const B = `assisted-b-${run}`;
  const staff = `staff-assisted-${run}`;

  before(async () => {
    base = createPrismaClient(url!);
    await base.user.create({ data: { id: owner, name: "Dona Ana", email: `delivered+assisted-${run}@resend.dev`, emailVerified: true } });
    for (const id of [A, B]) await base.organization.create({ data: { id, name: `Empresa ${id}`, slug: id, createdAt: new Date() } });
    await base.platformUser.create({ data: { id: staff, name: "Suporte Teste", email: `delivered+staff-assisted-${run}@resend.dev`, role: "SUPPORT" } });
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("uma de cada vez, 1 hora, só para a empresa que autorizou", async () => {
    const now = new Date();
    const both = await Promise.all([grantAssistedAccess(base, { tenantId: A, userId: owner }, now), grantAssistedAccess(base, { tenantId: A, userId: owner }, now)]);
    assert.equal(both.filter((r) => r.ok).length, 1, "dois cliques ao mesmo tempo abrem uma só");
    assert.deepEqual(both.find((r) => !r.ok), { ok: false, error: ASSISTED_MESSAGES.alreadyActive });

    const open = await activeGrant(base, A, now);
    assert.ok(open);
    assert.equal(open.expiresAt.getTime() - open.grantedAt.getTime(), HOUR);
    assert.equal(await activeGrant(base, B, now), null, "a autorização de A não abre B");
    assert.equal(await activeGrant(base, A, new Date(now.getTime() + HOUR)), null, "acaba ao fim da hora");

    assert.deepEqual(await revokeAssistedAccess(base, { tenantId: B, userId: owner }, now), { ok: false, error: ASSISTED_MESSAGES.notActive });
    assert.equal((await revokeAssistedAccess(base, { tenantId: A, userId: owner }, now)).ok, true);
    assert.equal(await activeGrant(base, A, now), null);
    assert.deepEqual(await revokeAssistedAccess(base, { tenantId: A, userId: owner }, now), { ok: false, error: ASSISTED_MESSAGES.notActive });

    const again = await grantAssistedAccess(base, { tenantId: A, userId: owner }, new Date(now.getTime() + 1000));
    assert.ok(again.ok, "depois de terminar, pode autorizar de novo");
  });

  test("a empresa vê o que a equipa abriu, com o nome de quem abriu, e só o seu", async () => {
    await base.platformAuditLog.create({ data: { action: "company.assisted_document_viewed", actorId: staff, actorRole: "SUPPORT", tenantId: A, targetType: "document", targetId: "doc-1", metadata: { number: "FT 2026/1" } } });
    await base.platformAuditLog.create({ data: { action: "company.assisted_documents_viewed", actorId: staff, actorRole: "SUPPORT", tenantId: B, targetType: "support_access_grant", targetId: randomUUID() } });
    await base.platformAuditLog.create({ data: { action: "company.note_added", actorId: staff, actorRole: "SUPPORT", tenantId: A, targetType: "organization", targetId: A } });
    const history = await assistedAccessHistory(base, A);
    assert.deepEqual(history.views.map((v) => [v.who, v.what]), [["Suporte Teste", "Abriu o documento FT 2026/1"]], "só as visualizações, só desta empresa");
    assert.ok(history.grants.length >= 2);
    assert.equal(history.grants.find((g) => g.revokedAt)?.revokedBy, "Dona Ana");
  });

  test("a base recusa apagar, prolongar ou reabrir", async () => {
    const row = await base.supportAccessGrant.findFirstOrThrow({ where: { tenantId: A, revokedAt: { not: null } } });
    await rejectsWith(base.supportAccessGrant.delete({ where: { id: row.id } }), "42501");
    await rejectsWith(base.supportAccessGrant.update({ where: { id: row.id }, data: { revokedAt: null, revokedBy: null } }), "42501");
    const open = await activeGrant(base, A);
    assert.ok(open);
    await rejectsWith(base.supportAccessGrant.update({ where: { id: open.id }, data: { expiresAt: new Date(open.expiresAt.getTime() + HOUR) } }), "42501");
    await rejectsWith(base.supportAccessGrant.create({ data: { tenantId: B, grantedBy: owner, grantedAt: new Date(), expiresAt: new Date(Date.now() + 2 * HOUR) } }), "23514");
  });
});
