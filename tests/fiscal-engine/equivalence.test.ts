// Equivalência: o Fiscal Engine e a fachada que o usa desde a M2 (src/modules/invoicing/domain/calculate.ts)
// têm de produzir EXACTAMENTE os mesmos valores que o cálculo anterior, guardado como cópia congelada em
// tests/fiscal-engine/reference/legacy-calculate.ts.
// Taxas de 10%, 14% e 0% isento usadas aqui são FICTÍCIAS (só exercitam a aritmética).
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateDocument as legacyCalculate } from "./reference/legacy-calculate.ts";
import { calculateDocument as facadeCalculate } from "../../src/modules/invoicing/domain/calculate.ts";
import { CONFIGURED_TAX_RATES, NO_TAX, type TaxRate } from "../../src/modules/invoicing/config/tax-rates.ts";
import { calculateFiscalDocument } from "../../src/modules/fiscal-engine/domain/calculate.ts";
import { ROUNDING_V1 } from "../../src/modules/fiscal-engine/domain/rounding.ts";
import { lineFromLegacy, ruleFromLegacyTaxRate } from "../../src/modules/fiscal-engine/legacy-adapter.ts";
import type { LineInput } from "../../src/modules/invoicing/domain/calculate.ts";

const FAKE: TaxRate[] = [
  { id: "t10", label: "Fictícia 10%", ratePercent: "10", kind: "standard", confirmed: true },
  { id: "t14", label: "Fictícia 14%", ratePercent: "14", kind: "standard", confirmed: true },
  { id: "ex0", label: "Fictícia isenta 0%", ratePercent: "0", kind: "exempt", confirmed: true },
];

function compare(lines: LineInput[], rates: readonly TaxRate[], label: string) {
  const legacy = legacyCalculate(lines, rates);
  const engine = calculateFiscalDocument(
    { fiscalDate: "2026-10-29", catalog: rates.map(ruleFromLegacyTaxRate), rounding: ROUNDING_V1 },
    lines.map((l, i) => lineFromLegacy(l, `l${i}`)),
  );
  legacy.lines.forEach((r, i) => {
    const e = engine.lines[i];
    assert.deepEqual(
      { gross: e.gross, discount: e.discount, base: e.base, tax: e.tax, total: e.total },
      r,
      `${label}: linha ${i} difere`,
    );
  });
  assert.deepEqual(
    { subtotal: engine.totals.subtotal, discount: engine.totals.discount, net: engine.totals.net, tax: engine.totals.tax, total: engine.totals.total },
    { subtotal: legacy.subtotal, discount: legacy.discountTotal, net: legacy.netTotal, tax: legacy.taxTotal, total: legacy.total },
    `${label}: totais diferem`,
  );
  assert.deepEqual(
    engine.byCategory.map((c) => ({ label: c.label, ratePercent: c.ratePercent, base: c.base, tax: c.taxAmount })),
    legacy.taxes.map((t) => ({ label: t.label, ratePercent: t.ratePercent, base: t.base, tax: t.tax })),
    `${label}: quadro de impostos difere`,
  );
  // A fachada (o que a UI e o servidor usam) dá o mesmo objecto, campo a campo, que o cálculo anterior.
  assert.deepEqual(facadeCalculate(lines, rates), legacy, `${label}: fachada difere do cálculo anterior`);
  return engine;
}

const L = (quantity: string, unitPrice: string, discountPercent = "0", taxRateId = NO_TAX.id): LineInput => ({
  quantity,
  unitPrice,
  discountPercent,
  taxRateId,
});

test("equivalência: configuração de produção actual (só 'sem imposto')", () => {
  const e = compare([L("8", "15000"), L("1", "120000", "5")], CONFIGURED_TAX_RATES, "produção");
  assert.equal(e.totals.total, "234000.00");
  assert.equal(e.issuable, true);
  assert.equal(e.byCategory.length, 0);
});

test("equivalência: casos-armadilha dos testes existentes", () => {
  const rates = [...CONFIGURED_TAX_RATES, ...FAKE];
  compare([L("1", "33.33", "0", "t10")], rates, "33,33");
  compare([L("3", "33.333", "10", "t10")], rates, "desconto");
  compare([L("1", "0.333", "0", "t10"), L("1", "0.333", "0", "t10"), L("1", "0.333", "0", "t10")], rates, "três linhas");
  compare([L("1.5", "1000"), L("2", "500", "100")], rates, "fraccionária e 100%");
  compare([L("1", "0.1"), L("1", "0.2")], rates, "0,1+0,2");
  compare([L("1", "100", "0", "ex0"), L("2", "50", "0", "t14"), L("1", "10")], rates, "vários tratamentos");
  compare([], rates, "documento vazio");
});

// Gerador determinístico (mulberry32) — sem Math.random para os testes serem reprodutíveis.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("equivalência: 2000 documentos aleatórios (semente fixa)", () => {
  const r = rng(20261029);
  const rates = [...CONFIGURED_TAX_RATES, ...FAKE];
  const ids = rates.map((x) => x.id);
  const dec = (max: number, places: number) => (r() * max).toFixed(places);
  for (let doc = 0; doc < 2000; doc++) {
    const n = 1 + Math.floor(r() * 6);
    const lines = Array.from({ length: n }, () =>
      L(dec(50, Math.floor(r() * 4)), dec(2_000_000, Math.floor(r() * 7)), r() < 0.6 ? "0" : dec(100, Math.floor(r() * 3)), ids[Math.floor(r() * ids.length)]),
    );
    compare(lines, rates, `doc ${doc}`);
  }
});

test("divergência deliberada: regra inexistente → mesmos valores, mas erro explícito", () => {
  const e = compare([L("2", "50", "0", "nao-existe")], CONFIGURED_TAX_RATES, "inexistente");
  assert.equal(e.issuable, false);
  assert.equal(e.issues[0].code, "FE-RULE-NOT-FOUND");
});

test("equivalência: taxas do editor vindas das regras activas do catálogo (IVA 14% e isento)", async () => {
  const { documentTaxRates } = await import("../../src/modules/invoicing/config/document-tax-rates.ts");
  const rates = documentTaxRates("2026-11-01", "2026-11-01");
  const e = compare(
    [L("3", "33.333", "0", "IVA-RATE-01"), L("1", "150000", "10", "IVA-RATE-01"), L("2", "1000", "0", "IVA-ISENTO")],
    rates,
    "catálogo",
  );
  assert.equal(e.totals.tax, "18914.00"); // 100,00 × 14% + 135 000 × 14%
});
