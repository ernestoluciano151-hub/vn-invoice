/**
 * Indicadores do dashboard. Os documentos «emitidos» são construídos à mão,
 * porque a emissão fiscal real continua bloqueada.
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
import { newReceipt, receiptTotal } from "../../src/modules/documents/domain/receipts.ts";
import {
  aging,
  billed,
  change,
  monthRange,
  monthlySeries,
  previousYear,
  quarterSummary,
  received,
  topDebtors,
  yearRange,
} from "../../src/modules/documents/domain/insights.ts";
import { Money } from "../../src/modules/invoicing/domain/money.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";

const TODAY = "2026-11-01";
const NOW = "2026-11-01T12:00:00.000Z";
const RATES = documentTaxRates(TODAY, TODAY);

const alfa: Customer = { ...EMPTY_CUSTOMER, id: "c1", name: "Alfa, Lda", taxId: "5000000001" };
const beta: Customer = { ...EMPTY_CUSTOMER, id: "c2", name: "Beta, Lda", taxId: "5000000002" };

let seq = 0;

/** Documento emitido à mão: 1 linha isenta, para o total ser o preço. */
function issued(type: DocumentTypeCode, customer: Customer, price: string, issueDate: string, dueDate = issueDate, taxed = false): StoredDocument {
  const base = createInitialDraft(issueDate, "auto", "tmp", { documentType: type, paymentTermId: "net30" });
  const draft: InvoiceDraft = {
    ...base,
    customer,
    dueDate,
    lines: [
      {
        key: "L1",
        catalogItemId: null,
        code: "",
        description: "Serviço",
        unit: "un",
        quantity: "1",
        unitPrice: price,
        discountPercent: "0",
        taxRateId: taxed ? "IVA-RATE-01" : "IVA-ISENTO",
        exemptionCode: taxed ? null : "M02",
      },
    ],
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

test("facturado: líquido de notas de crédito, sem pró-formas nem anulados", () => {
  const ft = issued("invoice", alfa, "100000", "2026-10-05");
  const nc = issued("credit_note", alfa, "30000", "2026-10-10");
  const pp = issued("proforma", alfa, "999999", "2026-10-06");
  const cancelled = { ...issued("invoice", beta, "50000", "2026-10-07"), status: "cancelled" as const };
  const r = billed([ft, nc, pp, cancelled], monthRange(2026, 10));
  assert.equal(r.total.toFixed(2), "70000.00");
  assert.equal(r.tax.toFixed(2), "0.00");
});

test("hoje, mês e ano batem certo entre si", () => {
  const docs = [issued("invoice", alfa, "140000", TODAY), issued("invoice", alfa, "60000", "2026-11-20"), issued("invoice", beta, "10000", "2026-02-01")];
  const day = billed(docs, { from: TODAY, to: TODAY }).total;
  const month = billed(docs, monthRange(2026, 11)).total;
  const year = billed(docs, yearRange(2026)).total;
  assert.ok(day.lte(month) && month.lte(year));
  assert.equal(year.toFixed(2), "210000.00");
  const quarters = quarterSummary(docs, 2026);
  assert.equal(quarters.reduce((s, q) => s.plus(q.billed), new Money(0)).toFixed(2), year.toFixed(2));
});

test("recebido conta pela data do recibo, e a factura-recibo pela emissão", () => {
  const ft = issued("invoice", alfa, "100000", "2026-09-10");
  const docs = [ft, receipt(alfa, ft, "40000", "2026-10-02"), issued("invoice_receipt", beta, "25000", "2026-10-15")];
  assert.equal(received(docs, monthRange(2026, 9)).toFixed(2), "0.00");
  assert.equal(received(docs, monthRange(2026, 10)).toFixed(2), "65000.00");
  assert.equal(receiptTotal(docs[1].payment), "40000.00");
  const q = quarterSummary(docs, 2026);
  assert.equal(q[2].billed, "100000.00");
  assert.equal(q[3].received, "65000.00");
});

test("série mensal com 12 posições", () => {
  const s = monthlySeries([issued("invoice", alfa, "5000", "2026-03-31")], 2026, "billed");
  assert.equal(s.length, 12);
  assert.equal(s[2], "5000.00");
  assert.equal(s[3], "0.00");
});

test("ano anterior e variação", () => {
  assert.deepEqual(previousYear({ from: "2028-02-01", to: "2028-02-29" }), { from: "2027-02-01", to: "2027-02-28" });
  assert.equal(change(new Money(150), new Money(100)), "50.0");
  assert.equal(change(new Money(50), new Money(200)), "-75.0");
  assert.equal(change(new Money(50), new Money(0)), null);
});

test("antiguidade: a vencer e vencido por escalões, só o que está em aberto", () => {
  const ft1 = issued("invoice", alfa, "100000", "2026-10-01", "2026-11-15"); // a vencer
  const ft2 = issued("invoice", alfa, "50000", "2026-09-01", "2026-10-20"); // 12 dias
  const ft3 = issued("invoice", beta, "80000", "2026-06-01", "2026-07-01"); // 123 dias
  const docs = [ft1, ft2, ft3, receipt(beta, ft3, "30000", "2026-10-01")];
  const a = Object.fromEntries(aging(docs, TODAY).map((b) => [b.key, b.amount]));
  assert.deepEqual(a, { current: "100000.00", d30: "50000.00", d60: "0.00", d90: "0.00", older: "50000.00" });
});

test("quem mais deve: agrupa por NIF, ordena e calcula a parte de cada um", () => {
  const oldest = issued("invoice", alfa, "100000", "2026-10-01", "2026-10-15");
  const docs = [
    oldest,
    issued("invoice", { ...alfa, id: "c1-copia" }, "50000", "2026-10-02", "2026-12-01"),
    issued("invoice", beta, "50000", "2026-10-03", "2026-12-01"),
  ];
  const top = topDebtors(docs, TODAY);
  assert.equal(top.length, 2);
  assert.equal(top[0].name, "Alfa, Lda");
  assert.equal(top[0].open, "150000.00");
  assert.equal(top[0].overdue, "100000.00");
  assert.equal(top[0].documents, 2);
  assert.equal(top[0].share, "75");
  assert.equal(top[0].firstDocumentId, oldest.id);
  assert.equal(top[1].share, "25");
});
