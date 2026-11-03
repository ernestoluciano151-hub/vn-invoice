import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialDraft, newLine } from "../../src/modules/invoicing/domain/draft.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { PDF_TEMPLATE_VERSION, type DocumentPdfData } from "../../src/modules/documents/pdf/template.ts";
import { pdfFileName, renderDocumentPdf, sha256Hex } from "../../src/modules/documents/pdf/render.ts";
import type { CompanySnapshot } from "../../src/modules/documents/stored.ts";

const TODAY = "2026-11-03";
const company: CompanySnapshot = {
  name: "Empresa de Teste, Lda",
  taxId: "5000000001",
  address: "Rua da Missão, 10",
  municipality: "Luanda",
  province: "Luanda",
  country: "AO",
  phone: "+244 923 000 000",
  email: "geral@exemplo.ao",
  bankAccounts: [{ kind: "iban", value: "AO06 0000 0000 0000 0000 0000 0" } as CompanySnapshot["bankAccounts"][number]],
  footer: "Obrigado pela preferência.",
};

function data(state: DocumentPdfData["state"]): DocumentPdfData {
  const draft = createInitialDraft(TODAY, "PP", "l1");
  draft.documentType = "proforma";
  draft.customer = { name: "Cliente de Teste, Lda", taxId: "5000000002", address: "Avenida 4 de Fevereiro", municipality: "Luanda", province: "Luanda", country: "AO" } as never;
  draft.lines = [
    { ...newLine("l1"), code: "SRV-1", description: "Instalação e configuração com acentuação: ção, ã, é", quantity: "2", unitPrice: "15000" },
    { ...newLine("l2"), description: "Formação", quantity: "1,5", unitPrice: "10000", discountPercent: "10" },
  ];
  const rates = documentTaxRates(TODAY, TODAY);
  return {
    type: "proforma",
    number: state === "draft" ? null : "PP 2026/7",
    state,
    company,
    draft,
    totals: calculateDocument(draft.lines.map(toLineInput), rates),
    rates,
    issuedAt: "2026-11-03T10:00:00.000Z",
  };
}

test("o PDF sai como PDF, com o SHA-256 dos bytes que se guardam", async () => {
  const pdf = await renderDocumentPdf(data("issued"));
  assert.equal(pdf.content.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.equal(pdf.sizeBytes, pdf.content.length);
  assert.equal(pdf.sha256, sha256Hex(pdf.content));
  assert.match(pdf.sha256, /^[0-9a-f]{64}$/);
  assert.equal(pdf.templateVersion, PDF_TEMPLATE_VERSION);
  assert.ok(pdf.sizeBytes > 1000);
});

test("rascunho, anulado e sem linhas também se desenham", async () => {
  for (const state of ["draft", "cancelled"] as const) {
    const pdf = await renderDocumentPdf(data(state));
    assert.equal(pdf.content.subarray(0, 5).toString("latin1"), "%PDF-");
  }
  const empty = data("draft");
  empty.draft.lines = [];
  assert.ok((await renderDocumentPdf({ ...empty, totals: calculateDocument([], empty.rates) })).sizeBytes > 500);
});

test("o nome do ficheiro só leva caracteres seguros", () => {
  assert.equal(pdfFileName("Factura pró-forma", "PP 2026/7"), "Factura pro-forma PP 2026-7.pdf");
  assert.equal(pdfFileName("Factura pró-forma", null), "Factura pro-forma rascunho.pdf");
  assert.equal(pdfFileName('a"\r\nb', "x"), "a-b x.pdf");
});

test("recibo: PDF próprio, com os valores congelados de cada documento pago e o total recebido", async () => {
  const { newReceipt } = await import("../../src/modules/documents/domain/receipts.ts");
  const { receiptPdfData, paidDocumentIds } = await import("../../src/modules/documents/pdf/receipt-data.ts");
  const { renderReceiptPdf } = await import("../../src/modules/documents/pdf/render.ts");
  const { RECEIPT_TEMPLATE_VERSION } = await import("../../src/modules/documents/pdf/template.ts");
  const invoice = { id: "ft1", draft: { issueDate: "2026-10-01" }, totals: { total: "114000.00", taxTotal: "14000.00" } } as never;
  const payment = {
    mechanism: "TB" as const,
    allocations: [
      { documentId: "ft1", number: "FT 2026/1", amount: "60000.00" },
      { documentId: "sumiu", number: "FT 2026/2", amount: "500.00" },
    ],
  };
  const receipt = { ...newReceipt("r1", { customer: { name: "Cliente de Teste, Lda", taxId: "5000000002" } as never, issueDate: TODAY, payment, notes: "Pago por transferência." }, `${TODAY}T10:00:00.000Z`), number: "RG 2026/3" };
  assert.deepEqual(paidDocumentIds(receipt), ["ft1", "sumiu"]);

  const data = receiptPdfData(receipt, [invoice], company, "issued");
  assert.equal(data.total, "60500.00");
  assert.deepEqual(data.rows[0], { number: "FT 2026/1", issueDate: "2026-10-01", total: "114000.00", taxTotal: "14000.00", amount: "60000.00" });
  assert.deepEqual(data.rows[1], { number: "FT 2026/2", issueDate: null, total: null, taxTotal: null, amount: "500.00" });

  for (const state of ["issued", "draft", "cancelled"] as const) {
    const pdf = await renderReceiptPdf({ ...data, state });
    assert.equal(pdf.content.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.equal(pdf.sha256, sha256Hex(pdf.content));
    assert.equal(pdf.templateVersion, RECEIPT_TEMPLATE_VERSION);
  }
});
