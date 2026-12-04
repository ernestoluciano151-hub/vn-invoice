// Modelo alargado das regras fiscais (doc. 06 §4, Fase 9): base legal estruturada, tipos de operação e
// condições declarativas. Valida-se a forma; o cálculo não lê as condições e o catálogo não muda.
// As regras de teste aqui são FICTÍCIAS, salvo o catálogo v1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG_V1 } from "../../src/modules/fiscal-engine/catalog/catalog-v1.ts";
import { calculateFiscalDocument } from "../../src/modules/fiscal-engine/domain/calculate.ts";
import { ROUNDING_V1 } from "../../src/modules/fiscal-engine/domain/rounding.ts";
import {
  fiscalRuleShapeErrors,
  parseConditions,
  parseLegalReference,
  parseOperationTypes,
} from "../../src/modules/fiscal-engine/domain/rule-schema.ts";
import type { FiscalRule } from "../../src/modules/fiscal-engine/domain/types.ts";

const fake: FiscalRule = {
  id: "TEST-RATE",
  version: 1,
  origin: "legal",
  tax: "IVA",
  treatment: "subject",
  ratePercent: "10",
  name: "Taxa fictícia",
  label: "Fictícia 10%",
  officialCode: null,
  legalBasis: "Base legal fictícia de teste",
  sourceUrl: null,
  requiresExemptionReason: false,
  validFrom: "2026-01-01",
  validTo: null,
  status: "confirmed",
  registerId: null,
  lastReviewed: null,
};

test("base legal estruturada: diploma e artigo obrigatórios, número e alínea opcionais", () => {
  const ok = parseLegalReference({ diploma: "Diploma fictício", article: "1.º", paragraph: "2", subparagraph: "a)" });
  assert.deepEqual(ok, { ok: true, value: { diploma: "Diploma fictício", article: "1.º", paragraph: "2", subparagraph: "a)" } });
  assert.deepEqual(parseLegalReference({ diploma: "Diploma fictício", article: "1.º" }), {
    ok: true,
    value: { diploma: "Diploma fictício", article: "1.º" },
  });
  for (const bad of [
    null,
    [],
    { article: "1.º" },
    { diploma: " ", article: "1.º" },
    { diploma: "D", article: "" },
    { diploma: "D", article: "1.º", paragraph: "" },
    { diploma: "D", article: "1.º", subparagraph: "a)" },
    { diploma: "D", article: "1.º", note: "campo inventado" },
  ]) {
    assert.equal(parseLegalReference(bad).ok, false, JSON.stringify(bad));
  }
});

test("condições: forma tipada, factos de uma lista fechada, operadores in/not_in, valores não vazios e distintos", () => {
  const ok = parseConditions([
    { kind: "fact", fact: "issuer.vatRegime", operator: "in", values: ["valor-de-teste"] },
    { kind: "fact", fact: "line.exemptionCode", operator: "not_in", values: ["M00", "M10"] },
    { kind: "evidence", description: "Comprovativo fictício" },
  ]);
  assert.equal(ok.ok, true);
  assert.deepEqual(parseConditions([]), { ok: true, value: [] });

  const bad = [
    { kind: "fact", fact: "customer.region", operator: "in", values: ["x"] },
    { kind: "fact", fact: "issuer.vatRegime", operator: "equals", values: ["x"] },
    { kind: "fact", fact: "issuer.vatRegime", operator: "in", values: [] },
    { kind: "fact", fact: "issuer.vatRegime", operator: "in", values: ["x", "x"] },
    { kind: "fact", fact: "issuer.vatRegime", operator: "in", values: [""] },
    { kind: "fact", fact: "issuer.vatRegime", operator: "in", values: ["x"], apply: true },
    { kind: "evidence", description: "" },
    { kind: "rate", value: "5" },
    "texto",
  ];
  for (const c of bad) assert.equal(parseConditions([c]).ok, false, JSON.stringify(c));
  assert.equal(parseConditions({}).ok, false);
});

test("condições: um motivo de isenção fora da tabela oficial da AGT é recusado", () => {
  const r = parseConditions([{ kind: "fact", fact: "line.exemptionCode", operator: "in", values: ["M99X"] }]);
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.errors.join(" "), /M99X/);
});

test("tipos de operação: lista não vazia de textos distintos", () => {
  assert.equal(parseOperationTypes(["venda-de-teste"]).ok, true);
  assert.equal(parseOperationTypes([]).ok, false);
  assert.equal(parseOperationTypes(["a", "a"]).ok, false);
  assert.equal(parseOperationTypes("a").ok, false);
});

test("forma da regra: todas as regras do catálogo v1 são válidas; uma regra mal formada é recusada", () => {
  for (const rule of CATALOG_V1) assert.deepEqual(fiscalRuleShapeErrors(rule), [], rule.id);
  assert.deepEqual(fiscalRuleShapeErrors({ ...fake, legal: { diploma: "D", article: "1.º" }, operationTypes: ["x"], conditions: [] }), []);
  assert.notDeepEqual(fiscalRuleShapeErrors({ ...fake, legal: { diploma: "", article: "1.º" } }), []);
  assert.notDeepEqual(fiscalRuleShapeErrors({ ...fake, conditions: [{ kind: "evidence", description: "" }] }), []);
  assert.notDeepEqual(fiscalRuleShapeErrors({ ...fake, operationTypes: [] }), []);
  assert.notDeepEqual(fiscalRuleShapeErrors({ ...fake, legalBasis: null }), []);
  assert.notDeepEqual(fiscalRuleShapeErrors({ ...fake, status: "active" }), [], "regra legal activa sem nota de activação");
  assert.notDeepEqual(fiscalRuleShapeErrors({ ...fake, validTo: "2025-12-31" }), []);
});

test("as condições não são avaliadas pelo cálculo: o resultado é o mesmo com ou sem elas", () => {
  const active: FiscalRule = { ...fake, status: "active", activationNote: "Activação fictícia só para o teste" };
  // Uma condição que, se fosse avaliada, excluiria esta linha.
  const conditioned: FiscalRule = {
    ...active,
    legal: { diploma: "Diploma fictício", article: "1.º" },
    operationTypes: ["operacao-de-teste"],
    conditions: [
      { kind: "fact", fact: "issuer.vatRegime", operator: "in", values: ["regime-que-nao-existe"] },
      { kind: "evidence", description: "Comprovativo que ninguém apresentou" },
    ],
  };
  const lines = [{ key: "a", quantity: "3", unitPrice: "33.33", discountPercent: "5", ruleId: "TEST-RATE" }];
  const run = (rule: FiscalRule) => calculateFiscalDocument({ fiscalDate: "2026-11-01", catalog: [rule], rounding: ROUNDING_V1 }, lines);
  const plain = run(active);
  const withConditions = run(conditioned);
  assert.deepEqual(withConditions.lines, plain.lines);
  assert.deepEqual(withConditions.totals, plain.totals);
  assert.deepEqual(withConditions.issues, plain.issues);
  assert.equal(withConditions.issuable, true);
  // E uma regra `confirmed` com condições continua a não se aplicar.
  assert.equal(run({ ...conditioned, status: "confirmed" }).issuable, false);
});
