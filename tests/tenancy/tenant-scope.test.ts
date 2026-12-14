// Isolamento entre empresas, segunda barreira: toda a operação numa tabela de negócio leva a empresa activa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTenantScopedModel, scopeQueryArgs, TenantScopeError } from "../../src/modules/tenancy/domain/tenant-scope.ts";

const T = "empresa-a";

test("leituras e contagens ficam presas à empresa activa", () => {
  assert.deepEqual(scopeQueryArgs("findMany", undefined, T), { where: { tenantId: T } });
  assert.deepEqual(scopeQueryArgs("findFirst", { where: { action: "x" } }, T), { where: { action: "x", tenantId: T } });
  assert.deepEqual(scopeQueryArgs("findUnique", { where: { id: "1" } }, T), { where: { id: "1", tenantId: T } });
  assert.deepEqual(scopeQueryArgs("count", { where: { OR: [{ a: 1 }, { b: 2 }] } }, T), {
    where: { OR: [{ a: 1 }, { b: 2 }], tenantId: T },
  });
});

test("criar grava sempre a empresa activa, também em lote", () => {
  assert.deepEqual(scopeQueryArgs("create", { data: { action: "x" } }, T), { data: { action: "x", tenantId: T } });
  assert.deepEqual(scopeQueryArgs("createMany", { data: [{ a: 1 }, { a: 2 }] }, T), {
    data: [
      { a: 1, tenantId: T },
      { a: 2, tenantId: T },
    ],
  });
});

test("pedir ou gravar dados de outra empresa é recusado", () => {
  assert.throws(() => scopeQueryArgs("findMany", { where: { tenantId: "empresa-b" } }, T), TenantScopeError);
  assert.throws(() => scopeQueryArgs("create", { data: { tenantId: "empresa-b" } }, T), TenantScopeError);
  assert.throws(() => scopeQueryArgs("updateMany", { where: {}, data: { tenantId: "empresa-b" } }, T), TenantScopeError);
  assert.throws(() => scopeQueryArgs("upsert", { where: { id: "1" }, create: {}, update: { tenantId: "empresa-b" } }, T), TenantScopeError);
});

test("alterar e apagar só tocam na empresa activa", () => {
  assert.deepEqual(scopeQueryArgs("updateMany", { where: { id: "1" }, data: { a: 1 } }, T), {
    where: { id: "1", tenantId: T },
    data: { a: 1 },
  });
  assert.deepEqual(scopeQueryArgs("delete", { where: { id: "1" } }, T), { where: { id: "1", tenantId: T } });
  assert.deepEqual(scopeQueryArgs("upsert", { where: { id: "1" }, create: { a: 1 }, update: { a: 2 } }, T), {
    where: { id: "1", tenantId: T },
    create: { a: 1, tenantId: T },
    update: { a: 2 },
  });
});

test("sem empresa activa ou com operação desconhecida, nada passa", () => {
  assert.throws(() => scopeQueryArgs("findMany", undefined, ""), TenantScopeError);
  assert.throws(() => scopeQueryArgs("findRaw", {}, T), TenantScopeError);
  assert.equal(isTenantScopedModel("AuditLog"), true);
  assert.equal(isTenantScopedModel("User"), false);
});

test("as séries, os pedidos de série e as submissões da AGT são tabelas de empresa; as versões das regras fiscais são globais", () => {
  assert.equal(isTenantScopedModel("AgtSeries"), true);
  assert.equal(isTenantScopedModel("AgtSeriesRequest"), true);
  assert.equal(isTenantScopedModel("AgtSubmission"), true);
  assert.equal(isTenantScopedModel("AgtSubmissionDocument"), true);
  assert.equal(isTenantScopedModel("AgtSubmissionEvent"), true);
  assert.equal(isTenantScopedModel("AgtDocumentCheck"), true);
  assert.equal(isTenantScopedModel("AgtDocumentListCheck"), true);
  assert.equal(isTenantScopedModel("AgtTaxpayerCredential"), true);
  assert.equal(isTenantScopedModel("FiscalRuleVersion"), false);
});
