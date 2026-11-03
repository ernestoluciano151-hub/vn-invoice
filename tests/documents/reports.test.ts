/**
 * Relatórios: somam só os totais congelados, batem certo com o painel (insights.ts) e nunca misturam
 * pró-formas, rascunhos ou anulados com o facturado. Documentos «emitidos» construídos à mão, porque a
 * emissão fiscal real continua bloqueada.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialDraft, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import { EMPTY_CUSTOMER, type Customer } from "../../src/modules/customers/types.ts";
import { newDocument, seriesFor } from "../../src/modules/documents/domain/lifecycle.ts";
import { newReceipt } from "../../src/modules/documents/domain/receipts.ts";
import { billed, monthRange, received } from "../../src/modules/documents/domain/insights.ts";
import {
  customerSummary,
  documentRows,
  documentRowsCsv,
  groupTotals,
  parseRange,
  periodSummary,
  rangePresets,
  taxSummary,
} from "../../src/modules/documents/domain/reports.ts";
import { Money } from "../../src/modules/invoicing/domain/money.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";

const TODAY = "2026-11-03";
const NOW = "2026-11-03T12:00:00.000Z";
const RATES = documentTaxRates(TODAY, TODAY);
const OCTOBER = monthRange(2026, 10);

const alfa: Customer = { ...EMPTY_CUSTOMER, id: "c1", name: "Alfa, Lda", taxId: "5000000001" };
const beta: Customer = { ...EMPTY_CUSTOMER, id: "c2", name: "=Beta; \"SA\"", taxId: "5000000002" };

let seq = 0;

type LineSpec = { price: string; taxed: boolean };

function issued(type: DocumentTypeCode, customer: Customer, lines: LineSpec[], issueDate: string, dueDate = issueDate): StoredDocument {
  const base = createInitialDraft(issueDate, "auto", "tmp", { documentType: type, paymentTermId: "net30" });
  const draft: InvoiceDraft = {
    ...base,
    customer,
    dueDate,
    lines: lines.map((l, i) => ({
      key: `L${i}`,
      catalogItemId: null,
      code: "",
      description: "Serviço",
      unit: "un",
      quantity: "1",
      unitPrice: l.price,
      discountPercent: "0",
      taxRateId: l.taxed ? "IVA-RATE-01" : "IVA-ISENTO",
      exemptionCode: l.taxed ? null : "M02",
    })),
  };
  const id = `d${++seq}`;
  const series = seriesFor(type, issueDate);
  return {
    ...newDocument(id, draft, NOW),
    status: "issued",
    series,
    sequence: seq,
    number: `${series}/${seq}`,
    totals: calculateDocument(draft.lines.map(toLineInput), RATES),
    issuedAt: NOW,
  };
}

function receipt(customer: Customer, doc: StoredDocument, amount: string, date: string): StoredDocument {
  const payment = { mechanism: "TB" as const, allocations: [{ documentId: doc.id, number: doc.number!, amount }] };
  const r = newReceipt(`r${++seq}`, { customer, issueDate: date, payment, notes: "" }, NOW);
  return { ...r, status: "issued", number: `RG 2026/${seq}`, issuedAt: NOW };
}

/** Um mês com tudo: facturas com e sem IVA, nota de crédito, factura-recibo, recibo, pró-forma, anulado e rascunho. */
function october() {
  const ft1 = issued("invoice", alfa, [{ price: "100000", taxed: true }, { price: "20000", taxed: false }], "2026-10-05", "2026-10-20");
  const ft2 = issued("invoice", beta, [{ price: "50000", taxed: true }], "2026-10-08", "2026-12-08");
  const nc = issued("credit_note", alfa, [{ price: "10000", taxed: true }], "2026-10-12");
  const fr = issued("invoice_receipt", beta, [{ price: "30000", taxed: false }], "2026-10-15");
  const rc = receipt(alfa, ft1, "40000", "2026-10-20");
  const pp = issued("proforma", alfa, [{ price: "999999", taxed: true }], "2026-10-06");
  const cancelledPp = { ...issued("proforma", beta, [{ price: "5000", taxed: true }], "2026-10-07"), status: "cancelled" as const };
  const draft = { ...issued("invoice", alfa, [{ price: "777", taxed: true }], "2026-10-09"), status: "draft" as const, number: null, series: null, sequence: null };
  const september = issued("invoice", alfa, [{ price: "8000", taxed: true }], "2026-09-30", "2026-10-30");
  return { ft1, ft2, nc, fr, rc, pp, cancelledPp, draft, september, all: [ft1, ft2, nc, fr, rc, pp, cancelledPp, draft, september] };
}

test("lista do período: sem rascunhos nem documentos de fora do período, por data", () => {
  const { all, draft, september } = october();
  const rows = documentRows(all, OCTOBER);
  assert.ok(!rows.some((r) => r.id === draft.id || r.id === september.id));
  assert.deepEqual(rows.map((r) => r.issueDate), [...rows.map((r) => r.issueDate)].sort());
  assert.equal(rows.length, 7);
});

test("a nota de crédito entra com sinal negativo e o anulado fica marcado, fora dos totais", () => {
  const { all, nc, cancelledPp } = october();
  const rows = documentRows(all, OCTOBER);
  const ncRow = rows.find((r) => r.id === nc.id)!;
  assert.ok(new Money(ncRow.total).isNegative());
  assert.equal(ncRow.total, new Money(nc.totals!.total).negated().toFixed(2));
  const cancelledRow = rows.find((r) => r.id === cancelledPp.id)!;
  assert.equal(cancelledRow.cancelled, true);
  const proformas = groupTotals(rows).find((g) => g.group === "proforma")!;
  assert.equal(proformas.count, 1);
  assert.equal(proformas.total, october().pp.totals!.total);
});

test("reconciliação: Σ dos retratos fiscais = facturado do painel, e Σ recebido = recebido do painel", () => {
  const { all } = october();
  const rows = documentRows(all, OCTOBER);
  const totals = groupTotals(rows);
  const fiscal = totals.find((g) => g.group === "fiscal")!;
  const b = billed(all, OCTOBER);
  assert.equal(fiscal.total, b.total.toFixed(2));
  assert.equal(fiscal.tax, b.tax.toFixed(2));
  assert.equal(fiscal.net, b.net.toFixed(2));

  const receipts = totals.find((g) => g.group === "receipt")!;
  const invoiceReceipts = rows.filter((r) => r.type === "invoice_receipt" && !r.cancelled).reduce((s, r) => s.plus(r.total), new Money(0));
  assert.equal(new Money(receipts.total).plus(invoiceReceipts).toFixed(2), received(all, OCTOBER).toFixed(2));

  const summary = periodSummary(all, OCTOBER);
  assert.equal(summary.billedTotal, b.total.toFixed(2));
  assert.equal(summary.received, received(all, OCTOBER).toFixed(2));
  assert.equal(summary.proformaCount, 1);
  assert.equal(summary.cancelledCount, 1);
});

test("impostos por taxa: somam o quadro congelado e batem com o imposto e a base facturados", () => {
  const { all } = october();
  const taxes = taxSummary(all, OCTOBER);
  const b = billed(all, OCTOBER);
  assert.equal(taxes.reduce((s, t) => s.plus(t.tax), new Money(0)).toFixed(2), b.tax.toFixed(2));
  assert.equal(taxes.reduce((s, t) => s.plus(t.base), new Money(0)).toFixed(2), b.net.toFixed(2));
  // Os rótulos e as taxas vêm do documento, não do catálogo actual.
  for (const t of taxes) assert.ok(t.label.length > 0);
});

test("os relatórios não recalculam: um retrato alterado à mão aparece tal como está guardado", () => {
  const { ft2 } = october();
  const frozen = { ...ft2, totals: { ...ft2.totals!, total: "12345.67", taxTotal: "1.23", netTotal: "12344.44" } };
  const [row] = documentRows([frozen], OCTOBER);
  assert.equal(row.total, "12345.67");
  assert.equal(periodSummary([frozen], OCTOBER).billedTax, "1.23");
});

test("por cliente: agrupa por NIF, líquido de notas de crédito, e mostra o que deve hoje", () => {
  const { all, ft1, nc } = october();
  const rows = customerSummary(all, OCTOBER);
  const a = rows.find((r) => r.taxId === "5000000001")!;
  assert.equal(a.documents, 2);
  assert.equal(a.total, new Money(ft1.totals!.total).minus(nc.totals!.total).toFixed(2));
  // Alfa deve a ft1 menos o recibo e a nota de crédito, mais a factura de Setembro (fora do período, mas em dívida).
  assert.ok(new Money(a.openToday).gt(0));
  const sumTotals = rows.reduce((s, r) => s.plus(r.total), new Money(0));
  assert.equal(sumTotals.toFixed(2), billed(all, OCTOBER).total.toFixed(2));
});

test("período: por omissão o mês corrente, e recusa datas trocadas, inválidas ou longas demais", () => {
  assert.deepEqual(parseRange(undefined, undefined, TODAY), { ok: true, range: { from: "2026-11-01", to: TODAY } });
  assert.deepEqual(parseRange("2026-10-01", "2026-10-31", TODAY), { ok: true, range: OCTOBER });
  assert.equal(parseRange("2026-10-31", "2026-10-01", TODAY).ok, false);
  assert.equal(parseRange("2026-02-30", "2026-03-01", TODAY).ok, false);
  assert.equal(parseRange("2020-01-01", "2026-01-01", TODAY).ok, false);
  const presets = Object.fromEntries(rangePresets("2026-01-15").map((p) => [p.key, p.range]));
  assert.deepEqual(presets["previous-month"], { from: "2025-12-01", to: "2025-12-31" });
  assert.deepEqual(presets["previous-year"], { from: "2025-01-01", to: "2025-12-31" });
});

test("CSV: BOM, ponto e vírgula, vírgula decimal, aspas e protecção contra fórmulas", () => {
  const { all } = october();
  const csv = documentRowsCsv(documentRows(all, OCTOBER));
  assert.ok(csv.startsWith("﻿Data;Tipo;Número"));
  assert.ok(csv.includes(`"'=Beta; ""SA"""`), "nome com fórmula, ponto e vírgula e aspas fica inofensivo");
  assert.match(csv, /;-\d+,\d{2}\r\n/, "a nota de crédito sai como número negativo, sem apóstrofo");
  assert.ok(!/;\d+\.\d{2}(;|\r\n)/.test(csv), "sem ponto decimal");
  assert.equal(csv.trimEnd().split("\r\n").length, 1 + documentRows(all, OCTOBER).length);
});
