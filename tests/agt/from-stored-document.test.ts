// Conversão de um documento guardado para o registarFactura (F4 parte 1, docs/agt/plano-homologacao.md).
// Os totais vêm do Fiscal Engine (issuanceTotals, como na emissão) e o conversor só os verifica contra as fórmulas
// da AGT (AGT-FE v2, lido a 07/12/2026). Nada sai para a rede. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG_V1 } from "../../src/modules/fiscal-engine/catalog/catalog-v1.ts";
import { issuanceTotals } from "../../src/modules/fiscal-engine/issuance.ts";
import { newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { newLine, type DraftLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import type { Customer } from "../../src/modules/customers/types.ts";
import type { CatalogItem } from "../../src/modules/products/types.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import { convertStoredDocument, type AgtConversion } from "../../src/modules/agt/mapping/from-stored-document.ts";
import { mapDocument } from "../../src/modules/agt/mapping/register-invoice.ts";
import { OPERATION_TYPES, OPERATION_TYPE_LABELS, suggestedOperationType } from "../../src/modules/agt/mapping/operation-types.ts";

const DATE = "2026-12-07";
const ISSUED_AT = new Date("2026-12-07T09:30:15.123Z");

const customer = (patch: Partial<Customer> = {}): Customer =>
  ({ id: "c1", name: "Cliente Exemplo, Lda", taxId: "5000000000", email: "", phone: "", address: "Rua 1", municipality: "Luanda", province: "Luanda", country: "Angola", ...patch }) as Customer;

const item = (patch: Partial<CatalogItem> = {}): CatalogItem => ({
  id: "i1",
  code: "SRV-01",
  type: "service",
  name: "Consultoria",
  unit: "serviço",
  unitPrice: "1000",
  taxRuleId: "IVA-RATE-01",
  ...patch,
});

const line = (key: string, from: CatalogItem | undefined, patch: Partial<DraftLine> = {}): DraftLine => ({ ...newLine(key, from), ...patch });

function issued(lines: DraftLine[], opts: { type?: DocumentTypeCode; customer?: Customer | null; draft?: Partial<InvoiceDraft> } = {}): StoredDocument {
  const type = opts.type ?? "invoice";
  const draft: InvoiceDraft = {
    documentType: type,
    seriesId: "s1",
    customer: opts.customer === undefined ? customer() : opts.customer,
    issueDate: DATE,
    paymentTermId: "net30",
    dueDate: DATE,
    paymentMethodId: "bank_transfer",
    currency: "AOA",
    notes: "",
    lines,
    ...opts.draft,
  };
  const doc = newDocument("doc-1", draft, ISSUED_AT.toISOString());
  const { totals } = issuanceTotals(lines.map(toLineInput), DATE);
  return { ...doc, status: "issued", series: "FT X", sequence: 1, number: "FT X/1", totals, issuedAt: ISSUED_AT.toISOString() };
}

const convert = (document: StoredDocument, extra: { agtDocumentNo?: string | null; originAgtDocumentNo?: string | null } = {}, catalog = CATALOG_V1) =>
  convertStoredDocument({ document, agtDocumentNo: extra.agtDocumentNo === undefined ? "FT FT6325S2C/7" : extra.agtDocumentNo, issuedAt: ISSUED_AT, originAgtDocumentNo: extra.originAgtDocumentNo }, catalog);

const codes = (r: AgtConversion) => (r.ok ? [] : r.problems.map((p) => p.code));

test("tipos de operação: os 12 da documentação, com texto, e a sugestão TB para produto e SG para serviço", () => {
  assert.deepEqual([...OPERATION_TYPES], ["SE", "SS", "STP", "SR", "SIF", "SHS", "ST", "SG", "TB", "AS", "QT", "RD"]);
  for (const code of OPERATION_TYPES) assert.ok(OPERATION_TYPE_LABELS[code].length > 0, code);
  assert.equal(suggestedOperationType("product"), "TB");
  assert.equal(suggestedOperationType("service"), "SG");
});

test("linha nova: copia o tipo de operação do artigo; artigo antigo recebe a sugestão; linha livre fica sem", () => {
  assert.equal(newLine("a", item({ operationType: "SE" })).operationType, "SE");
  assert.equal(newLine("b", item({ type: "product", unit: "un" })).operationType, "TB");
  assert.equal(newLine("c", item()).operationType, "SG");
  assert.equal(newLine("d").operationType, undefined);
});

test("factura com IVA 14%: código NOR do catálogo, valores congelados e cliente como companyName", () => {
  const doc = issued([line("l1", item(), { quantity: "2" })]);
  const r = convert(doc);
  assert.ok(r.ok, JSON.stringify(codes(r)));
  const d = r.document;
  assert.equal(d.documentNo, "FT FT6325S2C/7");
  assert.equal(d.documentType, "FT");
  assert.equal(d.documentStatus, "N");
  assert.equal(d.documentDate, DATE);
  assert.equal(d.systemEntryDate, "2026-12-07T09:30:15Z");
  assert.equal(d.customerTaxID, "5000000000");
  assert.equal(d.customerCountry, "AO");
  assert.equal(d.companyName, "Cliente Exemplo, Lda");
  assert.deepEqual(d.lines[0], {
    lineNumber: 1,
    operationType: "SG",
    productCode: "SRV-01",
    productDescription: "Consultoria",
    quantity: "2",
    unitOfMeasure: "serviço",
    unitPriceBase: "1000",
    unitPrice: "1000",
    netAmount: "2000.00",
    settlementAmount: "0.00",
    taxes: [{ taxType: "IVA", taxCountryRegion: "AO", taxCode: "NOR", taxPercentage: "14", taxContribution: "280.00" }],
  });
  assert.deepEqual(d.totals, { taxPayable: "280.00", netTotal: "2000.00", grossTotal: "2280.00" });

  // O objecto passa no mapeamento do pedido (números JSON exactos, crédito numa factura).
  const mapped = mapDocument(d);
  assert.equal(mapped.lines[0].creditAmount, 2000);
  assert.equal(mapped.lines[0].taxes[0].taxContribution, 280);
  assert.deepEqual(mapped.documentTotals, { taxPayable: 280, netTotal: 2000, grossTotal: 2280 });
});

test("desconto que dá cêntimos exactos: unitPrice com o desconto, settlementAmount com o valor descontado", () => {
  const r = convert(issued([line("l1", item(), { quantity: "3", discountPercent: "10" })]));
  assert.ok(r.ok, JSON.stringify(codes(r)));
  const l = r.document.lines[0];
  assert.equal(l.unitPriceBase, "1000");
  assert.equal(l.unitPrice, "900");
  assert.equal(l.netAmount, "2700.00");
  assert.equal(l.settlementAmount, "300.00");
  assert.equal(l.taxes[0].taxContribution, "378.00");
});

test("linha isenta: ISE com 0% e o motivo escolhido; consumidor final sai com 999999999", () => {
  const book = item({ code: "LIV-1", type: "product", unit: "un", name: "Livro", taxRuleId: "IVA-ISENTO", exemptionCode: "M13" });
  const r = convert(issued([line("l1", book)], { customer: customer({ taxId: "  " }) }));
  assert.ok(r.ok, JSON.stringify(codes(r)));
  assert.deepEqual(r.document.lines[0].taxes, [
    { taxType: "IVA", taxCountryRegion: "AO", taxCode: "ISE", taxPercentage: "0", taxContribution: "0.00", taxExemptionCode: "M13" },
  ]);
  assert.equal(r.document.lines[0].operationType, "TB");
  assert.equal(r.document.customerTaxID, null);
  assert.equal(mapDocument(r.document).customerTaxID, "999999999");
});

test("recusa: linha sem imposto configurado, linha livre sem código, unidade nem tipo de operação", () => {
  const free = line("l2", undefined, { description: "Trabalho extra", quantity: "1", unitPrice: "500", taxRateId: "IVA-RATE-01" });
  const r = convert(issued([line("l1", item({ taxRuleId: undefined })), free]));
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.deepEqual(
    r.problems.map((p) => [p.line, p.code]),
    [
      [1, "line_tax_rule"],
      [2, "line_operation_type"],
      [2, "line_code"],
      [2, "line_unit"],
    ],
  );
  // A mesma linha livre, com código, unidade e tipo escolhidos, passa.
  assert.ok(convert(issued([{ ...free, code: "EXTRA", unit: "hora", operationType: "SG" }])).ok);
});

test("recusa: P-AGT-17, montante da linha diferente do truncado da AGT (bruto e desconto arredondados ao meio)", () => {
  // 10,005 × 1: o motor arredonda para 10,01; a AGT trunca para 10,00.
  assert.deepEqual(codes(convert(issued([line("l1", item({ unitPrice: "10.005" }))]))), ["line_amount_rounding"]);
  // 100 com 33,333% de desconto: unitPrice 66,667; a AGT trunca para 66,66; o motor dá 66,67.
  assert.deepEqual(codes(convert(issued([line("l1", item({ unitPrice: "100" }), { discountPercent: "33,333" })]))), ["line_amount_rounding"]);
});

test("recusa: imposto diferente quando a base da AGT tem mais casas do que o montante (10,004 × 14%)", () => {
  // Montante: 10,00 nos dois. Imposto: AGT ⌈10,004 × 0,14⌉ = 1,41; motor ⌈10,00 × 0,14⌉ = 1,40.
  assert.deepEqual(codes(convert(issued([line("l1", item({ unitPrice: "10.004" }))]))), ["line_tax_rounding"]);
});

test("nota de crédito: referência ao número AGT da origem, débito no pedido; sem esse número, recusa", () => {
  const origin = { documentId: "doc-0", number: "FT X/1", type: "invoice" as const, issueDate: DATE, mention: "rectificação" as const, reason: "Devolução de parte do serviço" };
  const nc = issued([line("l1", item(), { originLineKey: "o1" })], { type: "credit_note", draft: { origin } });
  const r = convert(nc, { agtDocumentNo: "NC NC6325S2C/1", originAgtDocumentNo: "FT FT6325S2C/7" });
  assert.ok(r.ok, JSON.stringify(codes(r)));
  assert.equal(r.document.documentType, "NC");
  assert.deepEqual(r.document.lines[0].reference, { reference: "FT FT6325S2C/7", reason: "Devolução de parte do serviço" });
  const mapped = mapDocument(r.document);
  assert.equal(mapped.lines[0].debitAmount, 1000);
  assert.equal(mapped.lines[0].creditAmount, undefined);

  assert.deepEqual(codes(convert(nc, { agtDocumentNo: "NC NC6325S2C/1", originAgtDocumentNo: null })), ["credit_reference_missing"]);
  // I-29: na NC só sai o montante em que truncar e arredondar por excesso dão o mesmo.
  // 10,004 isento: truncar dá 10,00 (igual ao motor), por excesso daria 10,01.
  const odd = issued([line("l1", item({ unitPrice: "10.004", taxRuleId: "IVA-ISENTO", exemptionCode: "M13" }))], { type: "credit_note", draft: { origin } });
  assert.deepEqual(codes(convert(odd, { originAgtDocumentNo: "FT FT6325S2C/7" })), ["line_amount_rounding"]);
});

test("factura global: cada linha leva a data da operação; sem ela, recusa", () => {
  const period = { start: "2026-12-01", end: DATE };
  const ok = convert(issued([line("l1", item(), { operationDate: "2026-12-03" })], { type: "global_invoice", draft: { period } }));
  assert.ok(ok.ok, JSON.stringify(codes(ok)));
  assert.equal(ok.document.documentType, "FG");
  assert.equal(ok.document.lines[0].operationDate, "2026-12-03");
  assert.deepEqual(codes(convert(issued([line("l1", item())], { type: "global_invoice", draft: { period } }))), ["line_operation_date"]);
});

test("recusa: recibo, pró-forma, autofacturação, sem número AGT, cliente estrangeiro, adiantamentos, Cabinda", () => {
  const base = [line("l1", item())];
  for (const type of ["receipt", "proforma", "self_billing", "transport_guide", "order"] as const) {
    assert.deepEqual(codes(convert(issued(base, { type }))), ["type_not_supported"], type);
  }
  assert.deepEqual(codes(convert(issued(base), { agtDocumentNo: null })), ["agt_number_missing"]);
  assert.deepEqual(codes(convert(issued(base, { customer: customer({ country: "Portugal" }) }))), ["customer_country"]);
  assert.deepEqual(codes(convert(issued(base, { customer: null }))), ["customer_missing"]);
  assert.deepEqual(codes(convert(issued(base, { draft: { advanceIds: ["fa-1"] } }))), ["advances_not_supported"]);
  const cabinda = { ...issued(base), company: { name: "E", taxId: "1", address: "", municipality: "Cabinda", province: "Cabinda", country: "Angola", phone: "", email: "", bankAccounts: [] } };
  assert.deepEqual(codes(convert(cabinda)), ["cabinda_region"]);
  assert.deepEqual(codes(convert({ ...issued(base), status: "draft" })), ["not_issued"]);
});

test("recusa: totais congelados que não batem com as linhas", () => {
  const doc = issued([line("l1", item())]);
  const tampered = { ...doc, totals: { ...doc.totals!, taxTotal: "141.00", total: "1141.00" } };
  assert.deepEqual(codes(convert(tampered)), ["totals_mismatch"]);
  assert.deepEqual(codes(convert({ ...doc, totals: null })), ["totals_missing"]);
});

test("recusa: regra activa sem código oficial no catálogo (o conversor não inventa o taxCode)", () => {
  const catalog = CATALOG_V1.map((r) => (r.id === "IVA-RATE-01" ? { ...r, officialCode: null } : r));
  const r = convert(issued([line("l1", item())]), {}, catalog);
  assert.deepEqual(codes(r), ["line_tax_rule"]);
  // Regra inactiva na data (7% confirmada, não activa): recusa também.
  assert.deepEqual(codes(convert(issued([line("l1", item({ taxRuleId: "IVA-RATE-02" }))]))), ["line_tax_rule"]);
});
