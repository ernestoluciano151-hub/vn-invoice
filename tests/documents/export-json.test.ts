/**
 * Exportação em JSON: os valores são os congelados na emissão, os rascunhos nunca saem, e só vai para o ficheiro
 * o que foi escolhido (nada de logótipo, contas bancárias, contactos, utilizadores ou identificadores internos).
 * Documentos «emitidos» construídos à mão, porque a emissão fiscal real continua bloqueada.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CUSTOMER, type Customer } from "../../src/modules/customers/types.ts";
import {
  EXPORT_FORMAT_VERSION,
  buildDocumentsExport,
  exportDocument,
  serializeExport,
  type DocumentsExport,
  type ExportSource,
} from "../../src/modules/documents/domain/export-json.ts";
import { newDocument, seriesFor } from "../../src/modules/documents/domain/lifecycle.ts";
import { newReceipt } from "../../src/modules/documents/domain/receipts.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import { NO_TAX } from "../../src/modules/invoicing/config/tax-rates.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { createInitialDraft, type DraftLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";

const NOW = "2026-10-20T10:00:00.000Z";
const RATES = documentTaxRates("2026-10-20", "2026-10-20");
const customer: Customer = {
  ...EMPTY_CUSTOMER,
  id: "cliente-interno-1",
  name: "Alfa, Lda",
  taxId: "5000000001",
  address: "Rua A",
  email: "segredo-email@exemplo.test",
  phone: "segredo-telefone",
  contactName: "segredo-contacto",
};
const issuer = {
  name: "Empresa Teste",
  taxId: "5000000009",
  address: "Rua B",
  municipality: "Luanda",
  province: "Luanda",
  country: "Angola",
  phone: "segredo-telefone-empresa",
  email: "segredo-email-empresa@exemplo.test",
  logoDataUrl: "data:image/png;base64,segredo-logotipo",
  bankAccounts: [{ iban: "segredo-iban" }],
} as unknown as NonNullable<StoredDocument["company"]>;

const line = (over: Partial<DraftLine> = {}): DraftLine => ({
  key: "chave-interna",
  catalogItemId: "artigo-interno",
  code: "A1",
  description: "Serviço",
  unit: "UN",
  quantity: "3",
  unitPrice: "33.33",
  discountPercent: "10",
  taxRateId: "IVA-RATE-01",
  exemptionCode: null,
  operationType: "SG",
  ...over,
});

function issued(type: DocumentTypeCode, sequence: number, issueDate: string, lines: DraftLine[] = [line()], over: Partial<InvoiceDraft> = {}): StoredDocument {
  const draft: InvoiceDraft = { ...createInitialDraft(issueDate, "auto", "tmp", { documentType: type, paymentTermId: "net30" }), customer, lines, ...over };
  const series = seriesFor(type, issueDate);
  const doc = newDocument(`id-interno-${type}-${sequence}`, draft, NOW);
  return {
    ...doc,
    history: doc.history.map((e) => ({ ...e, actor: "segredo-utilizador" })),
    status: "issued",
    series,
    sequence,
    number: `${series}/${sequence}`,
    totals: calculateDocument(lines.map(toLineInput), RATES),
    company: issuer,
    issuedAt: NOW,
  };
}

const source = (document: StoredDocument, over: Partial<ExportSource> = {}): ExportSource => ({ document, agt: null, pdfSha256: null, ...over });
const one = (document: StoredDocument, over: Partial<ExportSource> = {}) => {
  const d = exportDocument(source(document, over));
  assert.ok(d);
  return d;
};
const file = (docs: StoredDocument[], period: DocumentsExport["period"] = null) =>
  buildDocumentsExport(docs.map((d) => one(d)), { company: { name: "Empresa Teste", taxId: "5000000009" }, period, exportedAt: NOW });

test("linhas, impostos e totais são os congelados, no texto decimal guardado", () => {
  const doc = issued("invoice", 1, "2026-10-05", [line(), line({ taxRateId: "IVA-ISENTO", exemptionCode: "M02" })]);
  const out = one(doc);
  const totals = doc.totals!;
  assert.deepEqual(out.totals, { gross: totals.subtotal, discount: totals.discountTotal, net: totals.netTotal, tax: totals.taxTotal, total: totals.total });
  out.lines.forEach((l, i) => {
    const frozen = totals.lines[i];
    assert.deepEqual([l.gross, l.discount, l.net, l.tax, l.total], [frozen.gross, frozen.discount, frozen.base, frozen.tax, frozen.total]);
    assert.equal(l.lineNumber, i + 1);
  });
  assert.deepEqual(out.lines.map((l) => [l.taxRuleId, l.taxPercentage, l.exemptionCode]), [["IVA-RATE-01", "14", null], ["IVA-ISENTO", "0", "M02"]]);
  assert.equal(out.lines[0].unitPrice, "33.33");
  assert.equal(out.taxes.length, 2);
});

test("lê os totais gravados e não volta a calcular", () => {
  const doc = issued("invoice", 1, "2026-10-05");
  const odd = { ...doc, totals: { ...doc.totals!, total: "123.45", lines: [{ ...doc.totals!.lines[0], tax: "9.99" }] } };
  const out = one(odd);
  assert.equal(out.totals?.total, "123.45");
  assert.equal(out.lines[0].tax, "9.99");
});

test("tipos: código da AGT, valor fiscal e nota de crédito com valores positivos e a referência", () => {
  const cases: [DocumentTypeCode, string | null, boolean][] = [
    ["invoice", "FT", true], ["invoice_receipt", "FR", true], ["advance_invoice", "FA", true],
    ["global_invoice", "FG", true], ["debit_note", "ND", true], ["credit_note", "NC", true], ["proforma", null, false],
  ];
  for (const [type, agtType, fiscal] of cases) {
    const out = one(issued(type, 1, "2026-10-05"));
    assert.deepEqual([out.type, out.agtType, out.fiscal], [type, agtType, fiscal]);
  }
  const origin = { documentId: "origem-interna", number: "FT 2026/1", type: "invoice" as const, issueDate: "2026-10-01", mention: "rectificação" as const, reason: "Preço errado" };
  const nc = one(issued("credit_note", 1, "2026-10-06", [line()], { origin }));
  assert.ok(Number(nc.totals!.total) > 0);
  assert.deepEqual(nc.references, [{ relation: "adjusts", type: "invoice", number: "FT 2026/1", mention: "rectificação", reason: "Preço errado" }]);
});

test("recibo: sem base nem imposto próprios, com o valor e os documentos pagos", () => {
  const payment = { mechanism: "TB" as const, allocations: [{ documentId: "pago-interno", number: "FT 2026/1", amount: "40.00" }, { documentId: "pago-interno-2", number: "FT 2026/2", amount: "2.50" }] };
  const r: StoredDocument = { ...newReceipt("r1", { customer, issueDate: "2026-10-07", payment, notes: "" }, NOW), status: "issued", number: "RG 2026/1", issuedAt: NOW };
  const out = one(r);
  assert.equal(out.totals, null);
  assert.deepEqual(out.taxes, []);
  assert.deepEqual(out.payment, { mechanism: "TB", amount: "42.50", allocations: [{ number: "FT 2026/1", amount: "40.00" }, { number: "FT 2026/2", amount: "2.50" }] });
  assert.equal(JSON.stringify(out).includes("pago-interno"), false);
});

test("rascunhos nunca saem; os anulados saem com o motivo", () => {
  const doc = issued("proforma", 1, "2026-10-05");
  assert.equal(exportDocument(source({ ...doc, status: "draft", number: null })), null);
  const cancelled = one({ ...doc, status: "cancelled", cancellation: { at: NOW, reason: "Pedido repetido" } });
  assert.equal(cancelled.status, "cancelled");
  assert.deepEqual(cancelled.cancellation, { at: NOW, reason: "Pedido repetido" });
});

test("linha sem imposto configurado: sem regra fiscal inventada", () => {
  const out = one(issued("proforma", 1, "2026-10-05", [line({ taxRateId: NO_TAX.id })]));
  assert.equal(out.lines[0].taxRuleId, null);
  assert.equal(out.lines[0].exemptionCode, null);
});

test("AGT: só o que se mostra ao utilizador, sem campos a mais", () => {
  const agt = {
    agtDocumentNo: "FT FT6325S2C/7",
    environment: "homologation" as const,
    state: "rejected" as const,
    penalty: false,
    submissions: [{ at: NOW, requestId: "REQ1", statusLabel: "Resultado recebido", result: "I" as const, errors: [{ code: "E12", description: "Texto oficial", raw: "segredo-bruto" }] }],
    requestBody: "segredo-assinatura",
  };
  const out = one(issued("invoice", 1, "2026-10-05"), { agt, pdfSha256: "a".repeat(64) });
  assert.deepEqual(out.agt, {
    documentNo: "FT FT6325S2C/7",
    environment: "homologation",
    state: "rejected",
    validatedWithPenalty: false,
    submissions: [{ createdAt: NOW, requestId: "REQ1", result: "I", errors: [{ code: "E12", description: "Texto oficial" }] }],
  });
  assert.equal(out.pdfSha256, "a".repeat(64));
});

test("nada de dados que não foram escolhidos", () => {
  const json = serializeExport(file([issued("invoice", 1, "2026-10-05"), issued("proforma", 1, "2026-10-06")]));
  for (const forbidden of ["segredo", "interno", "interna", "logo", "iban", "history", "actor"]) {
    assert.equal(json.toLowerCase().includes(forbidden), false, forbidden);
  }
});

test("ficheiro: cabeçalho, período com os dois limites incluídos, ordem por data e número", () => {
  const docs = [issued("invoice", 10, "2026-10-31"), issued("invoice", 2, "2026-10-31"), issued("invoice", 1, "2026-10-01"), issued("invoice", 11, "2026-11-01"), issued("invoice", 12, "2026-09-30")];
  const out = file(docs, { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(out.documents.map((d) => d.number), ["FT 2026/1", "FT 2026/2", "FT 2026/10"]);
  assert.equal(out.documentCount, 3);
  assert.equal(out.formatVersion, EXPORT_FORMAT_VERSION);
  assert.deepEqual(out.software, { productId: "VN INVOICE", productVersion: "1.0" });
  assert.deepEqual(JSON.parse(serializeExport(out)), out);
});
