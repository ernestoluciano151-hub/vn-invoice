// Testes do catálogo de planos decidido a 01/11/2026 (D-01, D-02).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  monthlyEquivalent,
  plansForDuration,
  savingsVsQuarterly,
  validateCatalog,
  type PlanCatalog,
} from "../../src/modules/plans/domain/catalog.ts";
import { DRAFT_PLAN_CATALOG } from "../../src/modules/plans/config/draft-catalog.ts";

const plan = (code: string) => DRAFT_PLAN_CATALOG.plans.find((p) => p.code === code)!;

test("a matriz decidida é válida e continua por publicar", () => {
  assert.deepEqual(validateCatalog(DRAFT_PLAN_CATALOG), []);
  assert.equal(DRAFT_PLAN_CATALOG.status, "draft");
});

test("o separador de 1 mês mostra só o START e o ENTERPRISE", () => {
  assert.deepEqual(plansForDuration(DRAFT_PLAN_CATALOG, "MONTHLY").map((p) => p.code), ["START", "ENTERPRISE"]);
});

test("os separadores de 3, 6 e 12 meses mostram ESSENCIAL, PRO, MAX e ENTERPRISE", () => {
  for (const d of ["QUARTERLY", "SEMIANNUAL", "ANNUAL"] as const) {
    assert.deepEqual(plansForDuration(DRAFT_PLAN_CATALOG, d).map((p) => p.code), ["ESSENCIAL", "PRO", "MAX", "ENTERPRISE"]);
  }
});

test("os descontos são iguais em todos os níveis: 5% no semestral e 10% no anual", () => {
  for (const code of ["ESSENCIAL", "PRO", "MAX"]) {
    assert.equal(savingsVsQuarterly(plan(code), "SEMIANNUAL"), 5, code);
    assert.equal(savingsVsQuarterly(plan(code), "ANNUAL"), 10, code);
    assert.equal(savingsVsQuarterly(plan(code), "QUARTERLY"), null, code);
  }
  assert.equal(savingsVsQuarterly(plan("START"), "MONTHLY"), null);
});

test("equivalente mensal arredondado ao kwanza", () => {
  assert.equal(monthlyEquivalent("20000", "QUARTERLY"), "6667");
  assert.equal(monthlyEquivalent("86400", "ANNUAL"), "7200");
  assert.equal(monthlyEquivalent("6500", "MONTHLY"), "6500");
});

test("o catálogo recusa preço mensal no ESSENCIAL, PRO ou MAX e outras durações no START", () => {
  const broken: PlanCatalog = {
    ...DRAFT_PLAN_CATALOG,
    plans: DRAFT_PLAN_CATALOG.plans.map((p) => {
      if (p.code === "PRO") return { ...p, prices: { ...p.prices, MONTHLY: "8000" } };
      if (p.code === "START") return { ...p, prices: { ...p.prices, ANNUAL: "70000" } };
      return p;
    }),
  };
  const errors = validateCatalog(broken);
  assert.ok(errors.includes("PRO: duração MONTHLY não permitida"));
  assert.ok(errors.includes("START: duração ANNUAL não permitida"));
});

test("o catálogo recusa preços em falta, inválidos e preço público no ENTERPRISE", () => {
  const broken: PlanCatalog = {
    ...DRAFT_PLAN_CATALOG,
    plans: DRAFT_PLAN_CATALOG.plans.map((p) => {
      if (p.code === "MAX") return { ...p, prices: { QUARTERLY: "0", ANNUAL: "108000" } };
      if (p.code === "ENTERPRISE") return { ...p, prices: { ANNUAL: "1" } };
      return p;
    }),
  };
  const errors = validateCatalog(broken);
  assert.ok(errors.includes("MAX: preço QUARTERLY inválido"));
  assert.ok(errors.includes("MAX: falta o preço SEMIANNUAL"));
  assert.ok(errors.includes("ENTERPRISE: duração ANNUAL não permitida"));
});
