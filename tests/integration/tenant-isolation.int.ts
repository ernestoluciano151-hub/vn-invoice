// Acesso cruzado na base de dados (doc. 08, R-02): a empresa B nunca lê, altera nem apaga dados da empresa A.
// Corre na base de testes (npm run db:test:prepare && npm run test:integration). Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { TenantScopeError } from "../../src/modules/tenancy/domain/tenant-scope.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";

const url = process.env.TEST_DATABASE_URL;

describe("isolamento entre empresas na base de dados", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  // Empresas novas em cada execução: a auditoria é só de acrescentar e as linhas antigas ficam.
  const A = `isolamento-a-${randomUUID()}`;
  const B = `isolamento-b-${randomUUID()}`;
  let rowOfA: string;

  before(async () => {
    base = createPrismaClient(url!);
    const created = await scopedToTenant(base, A).auditLog.create({ data: { action: "tenant.updated", metadata: { teste: true } } });
    rowOfA = created.id;
    await scopedToTenant(base, B).auditLog.create({ data: { action: "tenant.updated" } });
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("criar grava a empresa activa", async () => {
    const row = await base.auditLog.findUniqueOrThrow({ where: { id: rowOfA } });
    assert.equal(row.tenantId, A);
  });

  test("a hora gravada é a hora real, sem desvio de fuso", async () => {
    const [{ drift }] = await base.$queryRaw<{ drift: number }[]>`
      select abs(extract(epoch from (now() - occurred_at)))::float as drift from audit_log where id = ${rowOfA}::uuid`;
    assert.ok(drift < 120, `desvio de ${drift} s entre a hora gravada e a hora da base`);
  });

  test("leitura: B não vê as linhas de A, nem pelo id", async () => {
    const db = scopedToTenant(base, B);
    const all = await db.auditLog.findMany();
    assert.ok(all.length >= 1);
    assert.ok(all.every((r) => r.tenantId === B));
    assert.equal(await db.auditLog.findUnique({ where: { id: rowOfA } }), null);
    assert.equal(await db.auditLog.findFirst({ where: { id: rowOfA } }), null);
    assert.equal(await db.auditLog.count({ where: { id: rowOfA } }), 0);
  });

  test("leitura: pedir explicitamente a empresa A a partir de B é recusado", async () => {
    await assert.rejects(scopedToTenant(base, B).auditLog.findMany({ where: { tenantId: A } }), TenantScopeError);
  });

  test("escrita: B não consegue gravar em nome de A", async () => {
    await assert.rejects(
      scopedToTenant(base, B).auditLog.create({ data: { action: "tenant.updated", tenantId: A } }),
      TenantScopeError,
    );
  });

  test("actualização e eliminação: as linhas de A nem são encontradas por B", async () => {
    const db = scopedToTenant(base, B);
    const updated = await db.auditLog.updateMany({ where: { id: rowOfA }, data: { action: "tenant.created" } });
    assert.equal(updated.count, 0);
    const deleted = await db.auditLog.deleteMany({ where: { id: rowOfA } });
    assert.equal(deleted.count, 0);
    await assert.rejects(db.auditLog.delete({ where: { id: rowOfA } }), /No record was found|not found/i);
    const row = await base.auditLog.findUniqueOrThrow({ where: { id: rowOfA } });
    assert.equal(row.action, "tenant.updated");
  });

  test("a auditoria é só de acrescentar, mesmo para a própria empresa", async () => {
    await assert.rejects(
      scopedToTenant(base, A).auditLog.updateMany({ where: { id: rowOfA }, data: { action: "tenant.created" } }),
      /só de acrescentar/,
    );
    await assert.rejects(scopedToTenant(base, A).auditLog.deleteMany({ where: { id: rowOfA } }), /só de acrescentar/);
  });
});
