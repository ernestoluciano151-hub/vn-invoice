// Totais na emissão: o servidor calcula com o Fiscal Engine e o catálogo real, e só congela se baterem
// com o que a pessoa viu no editor (a mesma fachada, com as taxas activas da data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { issuanceTotals } from "../../src/modules/fiscal-engine/issuance.ts";
import { calculateDocument, type LineInput } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { NO_TAX } from "../../src/modules/invoicing/config/tax-rates.ts";
import { createInitialDraft, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { newReceipt } from "../../src/modules/documents/domain/receipts.ts";
import { TAX_RULE_NOT_APPLICABLE, TOTALS_CHANGED, issuanceTotalsFor, sameTotals } from "../../src/modules/documents/domain/persistence.ts";
import { EMPTY_CUSTOMER } from "../../src/modules/customers/types.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";

const DATE = "2026-11-03";
const L = (quantity: string, unitPrice: string, discountPercent: string, taxRateId: string): LineInput => ({ quantity, unitPrice, discountPercent, taxRateId });
const LINES = [L("3", "33.333", "0", "IVA-RATE-01"), L("1", "150000", "10", "IVA-RATE-01"), L("2", "1000", "0", "IVA-ISENTO")];

function proforma(taxRateIds: string[]): StoredDocument {
  const base = createInitialDraft(DATE, "auto", "tmp", { documentType: "proforma" });
  const draft: InvoiceDraft = {
    ...base,
    lines: taxRateIds.map((taxRateId, i) => ({
      key: `L${i}`,
      catalogItemId: null,
      code: "",
      description: "Serviço",
      unit: "un",
      quantity: "2",
      unitPrice: "1234.56",
      discountPercent: "5",
      taxRateId,
      exemptionCode: taxRateId === "IVA-ISENTO" ? "M02" : null,
    })),
  };
  const doc = newDocument("d1", draft, `${DATE}T10:00:00.000Z`);
  // O que o browser envia: os totais da fachada, com as taxas activas da data.
  return { ...doc, totals: calculateDocument(draft.lines.map(toLineInput), documentTaxRates(DATE, DATE)) };
}

test("o servidor chega aos mesmos totais que o editor, campo a campo", () => {
  const server = issuanceTotals(LINES, DATE);
  assert.equal(server.issuable, true);
  assert.deepEqual(server.totals, calculateDocument(LINES, documentTaxRates(DATE, DATE)));
  assert.equal(server.totals.taxTotal, "18914.00");
});

test("regra desconhecida ou não activa: o motor não deixa emitir", () => {
  assert.equal(issuanceTotals([L("1", "100", "0", "nao-existe")], DATE).issuable, false);
  // IVA-RATE-02 está confirmada em fonte oficial mas não activa (catalog-v1).
  const inactive = issuanceTotals([L("1", "100", "0", "IVA-RATE-02")], DATE);
  assert.equal(inactive.issuable, false);
  assert.equal(inactive.issues[0].code, "FE-RULE-NOT-ACTIVE");
  // «Sem imposto» dos rascunhos antigos continua a calcular-se como antes.
  assert.equal(issuanceTotals([L("1", "100", "0", NO_TAX.id)], DATE).issuable, true);
});

test("emissão: congela os totais do servidor e recusa totais diferentes dos que a pessoa viu", () => {
  const ok = issuanceTotalsFor(proforma(["IVA-RATE-01", "IVA-ISENTO"]));
  assert.equal(ok.ok, true);

  const tampered = proforma(["IVA-RATE-01"]);
  tampered.totals = { ...tampered.totals!, taxTotal: "0.00", total: tampered.totals!.netTotal };
  assert.deepEqual(issuanceTotalsFor(tampered), { ok: false, error: TOTALS_CHANGED });

  assert.deepEqual(issuanceTotalsFor({ ...proforma(["IVA-RATE-01"]), totals: null }), { ok: false, error: TOTALS_CHANGED });

  const inactive = proforma(["IVA-RATE-02"]);
  assert.deepEqual(issuanceTotalsFor(inactive), { ok: false, error: TAX_RULE_NOT_APPLICABLE });
});

test("recibo: o total é a soma das imputações, sem imposto próprio", () => {
  const payment = { mechanism: "TB" as const, allocations: [{ documentId: "f1", number: "FT 2026/1", amount: "1500.50" }, { documentId: "f2", number: "FT 2026/2", amount: "99.50" }] };
  const r = newReceipt("r1", { customer: { ...EMPTY_CUSTOMER, id: "c" }, issueDate: DATE, payment, notes: "" }, `${DATE}T10:00:00.000Z`);
  const good = issuanceTotalsFor({ ...r, totals: { lines: [], subtotal: "1600.00", discountTotal: "0.00", netTotal: "1600.00", taxTotal: "0.00", total: "1600.00", taxes: [] } });
  assert.equal(good.ok, true);
  const bad = issuanceTotalsFor({ ...r, totals: { lines: [], subtotal: "1700.00", discountTotal: "0.00", netTotal: "1700.00", taxTotal: "0.00", total: "1700.00", taxes: [] } });
  assert.deepEqual(bad, { ok: false, error: TOTALS_CHANGED });
});

test("sameTotals compara linhas e quadro de impostos, não só o total", () => {
  const a = calculateDocument(LINES, documentTaxRates(DATE, DATE));
  assert.equal(sameTotals(a, structuredClone(a)), true);
  const b = structuredClone(a);
  b.taxes[0].label = "Outra";
  assert.equal(sameTotals(a, b), false);
  const c = structuredClone(a);
  c.lines[0].tax = "0.00";
  assert.equal(sameTotals(a, c), false);
});
