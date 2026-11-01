// Testes técnicos (T) do Fiscal Engine. Regras de teste FICTÍCIAS, salvo o catálogo v1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateFiscalDocument } from "../../src/modules/fiscal-engine/domain/calculate.ts";
import { applicableRules, checkApplicable, findRuleVersion } from "../../src/modules/fiscal-engine/domain/catalog.ts";
import { ROUNDING_V1 } from "../../src/modules/fiscal-engine/domain/rounding.ts";
import { validateItemFiscalConfig } from "../../src/modules/fiscal-engine/domain/validate.ts";
import { CATALOG_V1, RULE_UNCONFIGURED } from "../../src/modules/fiscal-engine/catalog/catalog-v1.ts";
import type { FiscalRule } from "../../src/modules/fiscal-engine/domain/types.ts";

const base: FiscalRule = {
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
  validTo: "2026-06-30",
  status: "active",
  registerId: null,
  lastReviewed: null,
};
const v2: FiscalRule = { ...base, version: 2, ratePercent: "12", validFrom: "2026-07-01", validTo: null };
const ctx = (fiscalDate: string, catalog: readonly FiscalRule[] = [base, v2]) => ({ fiscalDate, catalog, rounding: ROUNDING_V1 });
const line = (ruleId: string, key = "a") => ({ key, quantity: "1", unitPrice: "100", discountPercent: "0", ruleId });

test("catálogo v1: activas só a interna, 14% e isento (decisão do responsável); as restantes não são aplicadas", () => {
  const active = applicableRules(CATALOG_V1, "2026-11-01").map((r) => r.id);
  assert.deepEqual(active, [RULE_UNCONFIGURED, "IVA-RATE-01", "IVA-ISENTO"]);
  const ok = calculateFiscalDocument(ctx("2026-11-01", CATALOG_V1), [line("IVA-RATE-01")]);
  assert.equal(ok.totals.tax, "14.00");
  const r = calculateFiscalDocument(ctx("2026-11-01", CATALOG_V1), [line("IVA-RATE-04")]);
  assert.equal(r.issuable, false);
  assert.equal(r.issues[0].code, "FE-RULE-NOT-ACTIVE");
  assert.equal(r.totals.tax, "0.00");
});

test("catálogo v1: regras legais têm base legal, fonte e id do registo", () => {
  for (const rule of CATALOG_V1.filter((r) => r.origin === "legal")) {
    assert.ok(rule.legalBasis && rule.sourceUrl && rule.registerId, rule.id);
    if (rule.status === "active") assert.ok(rule.activationNote, `${rule.id} activa sem registo de quem a activou`);
  }
});

test("catálogo v1: regra do regime simplificado preparada mas NÃO activa", () => {
  const rule = CATALOG_V1.find((r) => r.id === "IVA-REG-SIMP-NOLIQ");
  assert.ok(rule);
  assert.equal(rule.status, "confirmed");
  assert.equal(rule.ratePercent, "0");
  assert.equal(rule.documentMention, "IVA — Regime Simplificado");
  const r = calculateFiscalDocument(ctx("2026-11-01", CATALOG_V1), [line("IVA-REG-SIMP-NOLIQ")]);
  assert.equal(r.issues[0].code, "FE-RULE-NOT-ACTIVE");
});

test("vigência: a mesma regra muda de versão conforme a data fiscal", () => {
  assert.equal(findRuleVersion([base, v2], "TEST-RATE", "2026-03-01")?.version, 1);
  assert.equal(findRuleVersion([base, v2], "TEST-RATE", "2026-08-01")?.version, 2);
  assert.equal(calculateFiscalDocument(ctx("2026-03-01"), [line("TEST-RATE")]).totals.tax, "10.00");
  assert.equal(calculateFiscalDocument(ctx("2026-08-01"), [line("TEST-RATE")]).totals.tax, "12.00");
});

test("vigência: antes do início → fora de vigência", () => {
  const r = calculateFiscalDocument(ctx("2025-12-31"), [line("TEST-RATE")]);
  assert.equal(r.issues[0].code, "FE-RULE-OUT-OF-VALIDITY");
});

test("estados: suspensa/expirada/substituída nunca são aplicadas", () => {
  for (const status of ["suspended", "expired", "superseded", "draft", "in_review", "rejected", "confirmed"] as const) {
    const c = checkApplicable([{ ...base, status, validTo: null }], "TEST-RATE", "2026-03-01");
    assert.equal(c.ok, false, status);
  }
});

test("regra legal sem base legal é recusada", () => {
  const c = checkApplicable([{ ...base, legalBasis: null }], "TEST-RATE", "2026-03-01");
  assert.equal(c.ok, false);
  if (!c.ok) assert.equal(c.issue.code, "FE-LEGAL-BASIS-MISSING");
});

test("isenção sem motivo → erro na configuração do artigo", () => {
  const exempt: FiscalRule = { ...base, id: "TEST-EX", treatment: "exempt", ratePercent: "0", requiresExemptionReason: true, validTo: null };
  assert.equal(validateItemFiscalConfig([exempt], { ruleId: "TEST-EX" }, "2026-03-01")[0].code, "FE-EXEMPT-REASON-MISSING");
  assert.deepEqual(validateItemFiscalConfig([exempt], { ruleId: "TEST-EX", exemptionCode: "MXX" }, "2026-03-01"), []);
  assert.equal(validateItemFiscalConfig([exempt], { ruleId: null }, "2026-03-01")[0].code, "FE-RULE-NOT-FOUND");
});

test("explicação: passos, regra, versão e base legal por linha", () => {
  const r = calculateFiscalDocument(ctx("2026-03-01"), [{ key: "x", quantity: "3", unitPrice: "33.333", discountPercent: "10", ruleId: "TEST-RATE" }]);
  const ex = r.explanations[0];
  assert.deepEqual(ex.rule, { id: "TEST-RATE", version: 1 });
  assert.equal(ex.legalBasis, "Base legal fictícia de teste");
  assert.deepEqual(ex.steps.map((s) => s.value), ["100.00", "10.00", "90.00", "9.00", "99.00"]);
  assert.deepEqual(r.rulesUsed, [{ id: "TEST-RATE", version: 1 }]);
  assert.equal(r.roundingPolicy, "rounding-v1");
});

test("determinismo: a mesma entrada produz exactamente o mesmo resultado", () => {
  const lines = [line("TEST-RATE", "a"), { ...line("TEST-RATE", "b"), quantity: "2.5", discountPercent: "7" }];
  assert.deepEqual(calculateFiscalDocument(ctx("2026-03-01"), lines), calculateFiscalDocument(ctx("2026-03-01"), lines));
});

test("totais por categoria: vários tratamentos agregados por regra e versão", () => {
  const ex: FiscalRule = { ...base, id: "TEST-EX", treatment: "exempt", ratePercent: "0", validTo: null, label: "Isenta fictícia" };
  const r = calculateFiscalDocument(ctx("2026-03-01", [base, ex, ...CATALOG_V1]), [
    line("TEST-RATE", "a"),
    line("TEST-EX", "b"),
    line("TEST-RATE", "c"),
    line(RULE_UNCONFIGURED, "d"),
  ]);
  assert.deepEqual(
    r.byCategory.map((c) => [c.ruleId, c.base, c.taxAmount]),
    [
      ["TEST-RATE", "200.00", "20.00"],
      ["TEST-EX", "100.00", "0.00"],
    ],
  );
  assert.equal(r.totals.total, "420.00");
});
