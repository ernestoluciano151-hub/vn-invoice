// Versões das regras fiscais na base de testes (doc. 06 §4, Fase 9): só de acrescentar, retrato coerente
// com as colunas, regra mal formada recusada antes de gravar. Gravar uma versão não muda o catálogo.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
// As regras gravadas aqui são cópias com ids «TEST-…»: a tabela é só de acrescentar e as linhas ficam.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { CATALOG_V1 } from "../../src/modules/fiscal-engine/catalog/catalog-v1.ts";
import type { FiscalRule } from "../../src/modules/fiscal-engine/domain/types.ts";
import { FiscalRuleVersionError, listFiscalRuleVersions, recordFiscalRuleVersion } from "../../src/modules/fiscal-engine/infrastructure/rule-versions.ts";

const url = process.env.TEST_DATABASE_URL;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

describe("versões das regras fiscais na base de dados", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const statusesBefore = CATALOG_V1.map((r) => `${r.id}@${r.version}:${r.status}`);
  const source = CATALOG_V1.find((r) => r.id === "IVA-RATE-02")!;
  const id = `TEST-${randomUUID()}`;
  const v1: FiscalRule = {
    ...source,
    id,
    legal: { diploma: "Código do IVA (cópia de teste)", article: "19.º", paragraph: "1", subparagraph: "b)" },
    operationTypes: ["operacao-de-teste"],
    conditions: [{ kind: "fact", fact: "issuer.vatRegime", operator: "in", values: ["valor-de-teste"] }],
  };

  before(() => {
    base = createPrismaClient(url!);
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("grava versões com autor, data, motivo e retrato; a lista sai por versão", async () => {
    await recordFiscalRuleVersion(base, { rule: v1, author: "teste-integracao", reason: "Versão de teste" });
    await recordFiscalRuleVersion(base, { rule: { ...v1, version: 2, validFrom: "2027-01-01" }, author: "teste-integracao", reason: "Nova vigência de teste" });
    const rows = await listFiscalRuleVersions(base, id);
    assert.deepEqual(rows.map((r) => r.version), [1, 2]);
    assert.equal((rows[0].snapshot as unknown as FiscalRule).status, "confirmed");
    assert.deepEqual((rows[0].snapshot as unknown as FiscalRule).legal, v1.legal);
    assert.ok(rows.every((r) => r.author === "teste-integracao" && r.recordedAt instanceof Date));
  });

  test("só de acrescentar: nem alterar, nem apagar, nem esvaziar; a mesma versão não se grava duas vezes", async () => {
    const [row] = await listFiscalRuleVersions(base, id);
    await rejectsWith(base.fiscalRuleVersion.update({ where: { id: row.id }, data: { reason: "reescrita" } }), "42501");
    await rejectsWith(base.fiscalRuleVersion.updateMany({ where: { ruleId: id }, data: { snapshot: { ...v1, status: "active" } as never } }), "42501");
    await rejectsWith(base.fiscalRuleVersion.deleteMany({ where: { ruleId: id } }), "42501");
    await rejectsWith(base.$executeRawUnsafe(`truncate "fiscal_rule_versions"`), "42501");
    await rejectsWith(recordFiscalRuleVersion(base, { rule: v1, author: "teste-integracao", reason: "repetida" }), "23505");
  });

  test("o retrato tem de coincidir com as colunas e uma regra mal formada nem chega à base", async () => {
    await rejectsWith(
      base.fiscalRuleVersion.create({ data: { ruleId: id, version: 9, author: "x", reason: "x", snapshot: { ...v1, version: 8 } as never } }),
      "23514",
    );
    await rejectsWith(
      base.fiscalRuleVersion.create({ data: { ruleId: `${id}-outra`, version: 1, author: "x", reason: "x", snapshot: v1 as never } }),
      "23514",
    );
    await assert.rejects(
      recordFiscalRuleVersion(base, { rule: { ...v1, version: 3, conditions: [{ kind: "evidence", description: "" }] }, author: "x", reason: "x" }),
      FiscalRuleVersionError,
    );
    await assert.rejects(recordFiscalRuleVersion(base, { rule: { ...v1, version: 3 }, author: " ", reason: "x" }), FiscalRuleVersionError);
    assert.deepEqual((await listFiscalRuleVersions(base, id)).map((r) => r.version), [1, 2]);
  });

  test("gravar versões não muda o catálogo em uso", () => {
    assert.deepEqual(CATALOG_V1.map((r) => `${r.id}@${r.version}:${r.status}`), statusesBefore);
  });
});
