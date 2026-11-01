import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialDraft, draftReducer, newLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { countErrors, toLineInput, validateDraft } from "../../src/modules/invoicing/domain/validate.ts";
import { documentTaxRates, selectableTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { NO_TAX } from "../../src/modules/invoicing/config/tax-rates.ts";
import {
  FISCAL_ISSUE_BLOCKED,
  cancelDocument,
  cloneDocument,
  convertProformaToInvoice,
  deleteDraft,
  detachLink,
  displayStatus,
  issueBlockers,
  issueDocument,
  newDocument,
  respondToProforma,
  seriesFor,
  updateDraft,
  validityDaysLeft,
  type IssueContext,
} from "../../src/modules/documents/domain/lifecycle.ts";
import { companyIssueErrors, companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";

const TODAY = "2026-11-01";
const NOW = "2026-11-01T12:00:00.000Z";
const RATES = documentTaxRates(TODAY, TODAY);

const customer = { id: "c1", name: "Cliente Exemplo, Lda", taxId: "5000000000", email: "", phone: "", address: "Rua 1", municipality: "Luanda", province: "Luanda", country: "Angola" };
const company = { ...EMPTY_COMPANY, name: "Empresa Exemplo, Lda", taxId: "5000000001", vatRegime: "general" as const, address: "Rua 2", province: "Luanda", phone: "923000000" };

function proformaDraft(issueDate = TODAY): InvoiceDraft {
  let d = createInitialDraft(issueDate, "auto", "l1", { documentType: "proforma", paymentTermId: "net15", defaultTaxRateId: "IVA-RATE-01" });
  d = draftReducer(d, { type: "setCustomer", customer });
  return draftReducer(d, { type: "updateLine", key: "l1", patch: { description: "Serviço", unitPrice: "150000" } });
}

function ctx(all: StoredDocument[], doc: StoredDocument, extra: Partial<IssueContext> = {}): IssueContext {
  return {
    all,
    today: TODAY,
    now: NOW,
    companyErrors: companyIssueErrors(company),
    company: companySnapshot(company),
    totals: calculateDocument(doc.draft.lines.map(toLineInput), RATES),
    ...extra,
  };
}

function issued(id: string, all: StoredDocument[] = [], issueDate = TODAY): StoredDocument {
  const doc = newDocument(id, proformaDraft(issueDate), NOW);
  const r = issueDocument(doc, ctx(all, doc));
  assert.ok(r.ok, r.ok ? "" : r.reasons.join(" "));
  return r.value;
}

test("taxas do editor: regras activas do Fiscal Engine, sem 'sem imposto' como opção", () => {
  const ids = selectableTaxRates(RATES).map((r) => r.id);
  assert.deepEqual(ids, ["IVA-ISENTO", "IVA-RATE-01"]);
  assert.ok(RATES.some((r) => r.id === NO_TAX.id)); // continua legível em rascunhos antigos
  const vat = RATES.find((r) => r.id === "IVA-RATE-01");
  assert.equal(vat?.ratePercent, "14");
});

test("linhas: item do catálogo traz a taxa e o motivo; linha livre usa a taxa predefinida", () => {
  const exempt = newLine("k", { id: "p", code: "P1", type: "service", name: "Livro", unit: "un", unitPrice: "1000", taxRuleId: "IVA-ISENTO", exemptionCode: "M13" });
  assert.equal(exempt.taxRateId, "IVA-ISENTO");
  assert.equal(exempt.exemptionCode, "M13");
  assert.equal(newLine("k2", undefined, "IVA-RATE-01").taxRateId, "IVA-RATE-01");
});

test("cálculo com IVA 14% e isento, e validação do motivo de isenção", () => {
  let d = proformaDraft();
  d = draftReducer(d, { type: "addLine", key: "l2", taxRateId: "IVA-ISENTO" });
  d = draftReducer(d, { type: "updateLine", key: "l2", patch: { description: "Livro", unitPrice: "1000" } });
  const totals = calculateDocument(d.lines.map(toLineInput), RATES);
  assert.equal(totals.taxTotal, "21000.00");
  assert.equal(totals.total, "172000.00");

  const e = validateDraft(d, RATES);
  assert.ok(e.lineErrors.l2.exemptionCode);
  d = draftReducer(d, { type: "updateLine", key: "l2", patch: { exemptionCode: "M13" } });
  assert.equal(countErrors(validateDraft(d, RATES)), 0);

  d = draftReducer(d, { type: "updateLine", key: "l2", patch: { taxRateId: NO_TAX.id } });
  assert.ok(validateDraft(d, RATES).lineErrors.l2.taxRateId);
});

test("pró-forma: emissão numera a série e congela empresa e totais", () => {
  const first = issued("d1");
  assert.equal(first.number, "PP 2026/1");
  assert.equal(first.status, "issued");
  assert.equal(first.response, "pending");
  assert.equal(first.totals?.total, "171000.00");
  assert.equal(first.company?.name, "Empresa Exemplo, Lda");
  const second = issued("d2", [first]);
  assert.equal(second.number, "PP 2026/2");
  assert.equal(seriesFor("proforma", "2027-01-02"), "PP 2027");
});

test("pró-forma: bloqueios antes de emitir", () => {
  const first = issued("d1");
  const older = newDocument("d2", proformaDraft("2026-10-30"), NOW);
  const future = newDocument("d3", proformaDraft("2026-11-05"), NOW);
  assert.match(issueBlockers(older, { all: [first], today: TODAY, companyErrors: [] }).join(), /PP 2026\/1/);
  assert.match(issueBlockers(future, { all: [], today: TODAY, companyErrors: [] }).join(), /posterior a hoje/);

  const incomplete = companyIssueErrors(EMPTY_COMPANY);
  assert.ok(incomplete.includes("NIF") && incomplete.includes("telefone"));
  const doc = newDocument("d4", proformaDraft(), NOW);
  const r = issueDocument(doc, ctx([], doc, { companyErrors: incomplete }));
  assert.ok(!r.ok && /dados da empresa/.test(r.reasons[0]));
});

test("factura: não é emitida até haver validação AGT e séries comunicadas", () => {
  const draft = { ...proformaDraft(), documentType: "invoice" as const };
  const doc = newDocument("f1", draft, NOW);
  assert.deepEqual(issueBlockers(doc, { all: [], today: TODAY, companyErrors: [] }), [FISCAL_ISSUE_BLOCKED]);
  assert.equal(issueDocument(doc, ctx([], doc)).ok, false);
});

test("rascunho: edita-se; depois de emitido, não", () => {
  const doc = newDocument("d1", proformaDraft(), NOW);
  const r = updateDraft(doc, { ...doc.draft, notes: "Nova nota" }, NOW);
  assert.ok(r.ok && r.value.draft.notes === "Nova nota");
  assert.equal(updateDraft(issued("d2"), doc.draft, NOW).ok, false);
});

test("pró-forma: aceitar, recusar e converter em factura ligada", () => {
  const p = issued("p1");
  const refused = respondToProforma(p, "refused", NOW);
  assert.ok(refused.ok && displayStatus(refused.value, TODAY).label === "Recusada");
  assert.equal(convertProformaToInvoice(refused.ok ? refused.value : p, "f1", NOW, TODAY).ok, false);

  const conv = convertProformaToInvoice(p, "f1", NOW, "2026-11-03");
  assert.ok(conv.ok);
  const { proforma, invoice } = conv.value;
  assert.equal(invoice.type, "invoice");
  assert.equal(invoice.status, "draft");
  assert.equal(invoice.draft.issueDate, "2026-11-03");
  assert.equal(invoice.draft.dueDate, "2026-11-18"); // mantém o prazo de 15 dias
  assert.deepEqual(invoice.links, [{ id: "p1", type: "proforma", number: "PP 2026/1", relation: "converted_from" }]);
  assert.equal(displayStatus(proforma, TODAY).label, "Convertida");
  assert.equal(convertProformaToInvoice(proforma, "f2", NOW, TODAY).ok, false); // só uma vez
  assert.equal(respondToProforma(proforma, "refused", NOW).ok, false);

  // Se o rascunho de factura for apagado, a pró-forma volta a poder ser convertida.
  const detached = detachLink(proforma, "f1", NOW, "Rascunho de factura apagado");
  assert.equal(detached.links.length, 0);
  assert.ok(convertProformaToInvoice(detached, "f3", NOW, TODAY).ok);
});

test("apagar rascunho exige motivo e deixa registo; documento emitido não se apaga", () => {
  const draft = newDocument("d1", proformaDraft(), NOW);
  assert.equal(deleteDraft(draft, "  ", NOW, "r1").ok, false);
  const r = deleteDraft(draft, "Criado por engano", NOW, "r1");
  assert.ok(r.ok && r.value.reason === "Criado por engano" && r.value.customerName === "Cliente Exemplo, Lda");
  assert.equal(deleteDraft(issued("d2"), "Criado por engano", NOW, "r2").ok, false);
});

test("anular pró-forma com motivo: fica guardada, número ocupado", () => {
  const p = issued("p1");
  assert.equal(cancelDocument(p, "abc", NOW).ok, false);
  const r = cancelDocument(p, "Cliente desistiu da compra", NOW);
  assert.ok(r.ok);
  assert.equal(r.value.status, "cancelled");
  assert.equal(r.value.number, "PP 2026/1");
  assert.deepEqual(r.value.cancellation, { at: NOW, reason: "Cliente desistiu da compra" });
  assert.equal(displayStatus(r.value, TODAY).label, "Anulada");
  assert.equal(cancelDocument(r.value, "Outra vez", NOW).ok, false);
  // O número anulado não volta a ser usado.
  assert.equal(issued("p2", [r.value]).number, "PP 2026/2");
});

test("factura emitida só se anula com nota de crédito", () => {
  const fake: StoredDocument = { ...issued("x"), type: "invoice" };
  const r = cancelDocument(fake, "Erro no preço", NOW);
  assert.ok(!r.ok && /nota de crédito/.test(r.reasons[0]));
});

test("estado e validade: expirada quando passa a data, dias em falta", () => {
  const p = issued("p1"); // válida 15 dias
  assert.equal(validityDaysLeft(p, TODAY), 15);
  assert.equal(displayStatus(p, TODAY).label, "Emitida");
  assert.equal(displayStatus(p, "2026-11-20").label, "Expirada");
  assert.equal(validityDaysLeft(p, "2026-11-20"), -4);
});

test("duplicar cria rascunho novo, datado de hoje e ligado ao original", () => {
  const p = issued("p1");
  const copy = cloneDocument(p, "p2", NOW, "2026-11-04");
  assert.equal(copy.status, "draft");
  assert.equal(copy.number, null);
  assert.equal(copy.draft.issueDate, "2026-11-04");
  assert.equal(copy.links[0].relation, "cloned_from");
  copy.draft.lines[0].description = "Alterada";
  assert.equal(p.draft.lines[0].description, "Serviço"); // o original não muda
});
