// O modelo alargado das regras (Fase 9, 04/12/2026) não activa nem muda nenhuma regra do catálogo.
// Esta lista é a cópia congelada do catálogo v1 antes da mudança: ids, versões, estados, taxas e tratamentos.
// Mudar um estado exige resposta profissional arquivada (doc. 06 §5) e a actualização consciente desta lista.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG_V1 } from "../../src/modules/fiscal-engine/catalog/catalog-v1.ts";

const FROZEN = [
  { id: "FE-INTERNAL-UNCONFIGURED", version: 1, status: "active", tax: "NONE", treatment: "unconfigured", ratePercent: "0" },
  { id: "IVA-RATE-01", version: 1, status: "active", tax: "IVA", treatment: "subject", ratePercent: "14" },
  { id: "IVA-RATE-02", version: 1, status: "confirmed", tax: "IVA", treatment: "subject", ratePercent: "7" },
  { id: "IVA-RATE-03", version: 1, status: "confirmed", tax: "IVA", treatment: "subject", ratePercent: "7" },
  { id: "IVA-RATE-04", version: 1, status: "confirmed", tax: "IVA", treatment: "subject", ratePercent: "5" },
  { id: "IVA-REG-SIMP-NOLIQ", version: 1, status: "confirmed", tax: "IVA", treatment: "not_subject", ratePercent: "0" },
  { id: "IVA-ISENTO", version: 1, status: "active", tax: "IVA", treatment: "exempt", ratePercent: "0" },
];

test("catálogo v1: estados, taxas e tratamentos iguais aos de antes do modelo alargado", () => {
  assert.deepEqual(
    CATALOG_V1.map(({ id, version, status, tax, treatment, ratePercent }) => ({ id, version, status, tax, treatment, ratePercent })),
    FROZEN,
  );
});

test("catálogo v1: nenhuma regra usa ainda os campos novos nem impostos sem regras validadas (II, IRT)", () => {
  for (const rule of CATALOG_V1) {
    assert.equal(rule.conditions, undefined, rule.id);
    assert.equal(rule.operationTypes, undefined, rule.id);
    assert.equal(rule.legal, undefined, rule.id);
    assert.ok(!(["II", "IRT"] as string[]).includes(rule.tax), rule.id);
  }
});
