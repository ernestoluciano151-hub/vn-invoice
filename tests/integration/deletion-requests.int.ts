// Pedidos de eliminação da conta na base de testes (decisões de 04/11/2026, §3): um em aberto de cada vez,
// motivo opcional até 1000 caracteres, nada muda depois de feito e só se cancela uma vez.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { cancelDeletionRequest, createDeletionRequest, openDeletionRequest } from "../../src/modules/tenancy/deletion-requests-store.ts";

const url = process.env.TEST_DATABASE_URL;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

describe("pedidos de eliminação da conta", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let db: PrismaClient;
  const run = randomUUID().slice(0, 8);
  const owner = `user-deletion-${run}`;

  async function company(label: string) {
    const id = `deletion-${label}-${run}`;
    await db.organization.create({ data: { id, name: `Empresa ${label}`, slug: id, createdAt: new Date() } });
    return id;
  }

  before(async () => {
    db = createPrismaClient(url!);
    await db.user.create({ data: { id: owner, name: "Dona", email: `${owner}@example.test`, emailVerified: true } });
  });

  after(async () => {
    if (!db) return;
    await db.organization.deleteMany({ where: { id: { endsWith: `-${run}` } } });
    await db.user.deleteMany({ where: { id: owner } });
    await db.$disconnect();
  });

  test("o pedido fica registado, com ou sem motivo, e só há um em aberto de cada vez", async () => {
    const A = await company("a");
    const first = await createDeletionRequest(db, A, owner, null);
    assert.ok(first);
    assert.equal(await createDeletionRequest(db, A, owner, "Outra vez"), null);
    const open = await openDeletionRequest(db, A);
    assert.equal(open?.id, first);
    assert.equal(open?.requestedByName, "Dona");
    // Outra empresa não é afectada.
    const B = await company("b");
    assert.equal(await openDeletionRequest(db, B), null);
    assert.ok(await createDeletionRequest(db, B, owner, "Fechámos a loja."));
  });

  test("cancelar fecha o pedido uma vez, com data e autor; depois pode pedir-se de novo", async () => {
    const C = await company("c");
    const id = await createDeletionRequest(db, C, owner, null);
    assert.equal(await cancelDeletionRequest(db, C, owner), id);
    assert.equal(await cancelDeletionRequest(db, C, owner), null);
    const row = await db.accountDeletionRequest.findUniqueOrThrow({ where: { id: id! } });
    assert.equal(row.status, "cancelled");
    assert.equal(row.closedBy, owner);
    assert.ok(row.closedAt);
    assert.equal(await openDeletionRequest(db, C), null);
    assert.ok(await createDeletionRequest(db, C, owner, null));
  });

  test("a base recusa mudar o pedido, reabri-lo, um motivo vazio ou longo e estados desconhecidos", async () => {
    const D = await company("d");
    const id = (await createDeletionRequest(db, D, owner, "Motivo"))!;
    await rejectsWith(db.accountDeletionRequest.update({ where: { id }, data: { reason: "Outro motivo" } }), "42501");
    await rejectsWith(db.accountDeletionRequest.update({ where: { id }, data: { requestedBy: "outra-pessoa" } }), "42501");
    await rejectsWith(db.accountDeletionRequest.update({ where: { id }, data: { status: "completed" } }), "42501");
    await rejectsWith(db.accountDeletionRequest.create({ data: { tenantId: await company("e"), requestedBy: owner, status: "completed" } }), "23514");
    await db.accountDeletionRequest.update({ where: { id }, data: { status: "cancelled", closedAt: new Date(), closedBy: owner } });
    await rejectsWith(db.accountDeletionRequest.update({ where: { id }, data: { status: "pending", closedAt: null, closedBy: null } }), "42501");
    await rejectsWith(db.accountDeletionRequest.create({ data: { tenantId: D, requestedBy: owner, reason: "" } }), "23514");
    await rejectsWith(db.accountDeletionRequest.create({ data: { tenantId: D, requestedBy: owner, reason: "a".repeat(1001) } }), "23514");
  });
});
