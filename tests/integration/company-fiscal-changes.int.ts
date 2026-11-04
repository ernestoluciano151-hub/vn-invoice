// Histórico do perfil fiscal na base de testes (decisões de 04/11/2026, §5): só de acrescentar.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";

const url = process.env.TEST_DATABASE_URL;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

describe("histórico do perfil fiscal", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let db: PrismaClient;
  const tenantId = `fiscal-history-${randomUUID().slice(0, 8)}`;

  before(() => {
    db = createPrismaClient(url!);
  });
  after(async () => {
    await db?.$disconnect();
  });

  test("regista-se, não se muda nem se apaga, e não aceita uma lista vazia", async () => {
    const row = await db.companyFiscalChange.create({
      data: { tenantId, changedBy: "user-x", changes: [{ field: "vatRegime", from: "general", to: "simplified" }] },
    });
    await rejectsWith(db.companyFiscalChange.update({ where: { id: row.id }, data: { changes: [{ field: "vatRegime", from: "x", to: "y" }] } }), "42501");
    await rejectsWith(db.companyFiscalChange.delete({ where: { id: row.id } }), "42501");
    await rejectsWith(db.$executeRawUnsafe(`TRUNCATE "company_fiscal_changes"`), "42501");
    await rejectsWith(db.companyFiscalChange.create({ data: { tenantId, changedBy: "user-x", changes: [] } }), "23514");
    assert.equal(await db.companyFiscalChange.count({ where: { tenantId } }), 1);
  });
});
