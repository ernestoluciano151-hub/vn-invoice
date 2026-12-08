// Correcção de um documento rejeitado pela AGT (F7, [DOC] E46): o rascunho novo, as ligações, a emissão e o que sai
// para a AGT (documentStatus "C" com rejectedDocumentNo). Puro, sem base nem rede. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cloneDocument, createCorrection, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { issueEffects } from "../../src/modules/documents/domain/related.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { newLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { issuanceTotals } from "../../src/modules/fiscal-engine/issuance.ts";
import type { Customer } from "../../src/modules/customers/types.ts";
import { convertStoredDocument } from "../../src/modules/agt/mapping/from-stored-document.ts";
import { buildFiscalInfo } from "../../src/modules/agt/submission/fiscal-info.ts";

const TODAY = "2026-12-08";
const NOW = "2026-12-08T10:00:00.000Z";
const LATER = "2026-12-08T11:00:00.000Z";
const customer = { id: "c", name: "Cliente de Teste", taxId: "5000000000", email: "", phone: "", address: "", municipality: "Luanda", province: "Luanda", country: "Angola" } as Customer;
const line = { ...newLine("l1", { id: "i", code: "TESTE-1", type: "service" as const, name: "Serviço de teste", unit: "serviço", unitPrice: "1000", taxRuleId: "IVA-RATE-01" }), quantity: "2" };

function issued(id: string, number: string, patch: Partial<InvoiceDraft> = {}): StoredDocument {
  const draft = { documentType: "invoice", seriesId: "s", customer, issueDate: "2026-12-07", dueDate: "2026-12-07", paymentTermId: "net30", paymentMethodId: "bank_transfer", currency: "AOA", notes: "", lines: [line], ...patch } as InvoiceDraft;
  const doc = newDocument(id, draft, NOW);
  const [series, seq] = number.split("/");
  return { ...doc, status: "issued", number, series, sequence: Number(seq), issuedAt: NOW, totals: issuanceTotals([toLineInput(line)], "2026-12-07").totals };
}

test("corrigir: rascunho novo do mesmo tipo, com a data de hoje, ligado ao rejeitado nos dois sentidos", () => {
  const rejected = issued("rej", "FT TESTFT1/7");
  const r = createCorrection(rejected, "FT TESTFT1/7", "cor", NOW, TODAY);
  assert.ok(r.ok);
  const { correction, rejected: after } = r.value;
  assert.equal(correction.status, "draft");
  assert.equal(correction.number, null);
  assert.equal(correction.type, "invoice");
  assert.equal(correction.draft.issueDate, TODAY);
  assert.deepEqual(correction.draft.correction, { documentId: "rej", number: "FT TESTFT1/7" });
  assert.deepEqual(correction.draft.lines, rejected.draft.lines, "o conteúdo vem igual, para emendar");
  assert.deepEqual(correction.links, [{ id: "rej", type: "invoice", number: "FT TESTFT1/7", relation: "corrects" }]);
  assert.match(correction.history[0].detail ?? "", /Correcção de FT TESTFT1\/7/);
  // O rejeitado não muda no que é fiscal: só ganha a ligação e o evento.
  assert.deepEqual(after.draft, rejected.draft);
  assert.deepEqual(after.totals, rejected.totals);
  assert.equal(after.number, rejected.number);
  assert.deepEqual(after.links.at(-1), { id: "cor", type: "invoice", number: null, relation: "corrected_by" });
  assert.equal(after.history.at(-1)?.action, "corrected");
});

test("corrigir: recusa rascunhos, pró-formas, um segundo pedido e um rejeitado sem número da AGT", () => {
  const draft = newDocument("d", issued("x", "FT A/1").draft, NOW);
  assert.equal(createCorrection(draft, "FT A/1", "c", NOW, TODAY).ok, false);
  const proforma = { ...issued("p", "PP 2026/1"), type: "proforma" as const, draft: { ...issued("p", "PP 2026/1").draft, documentType: "proforma" as const } };
  assert.equal(createCorrection(proforma, "PP 2026/1", "c", NOW, TODAY).ok, false);
  const already = issued("rej", "FT TESTFT1/7");
  already.links = [{ id: "c1", type: "invoice", number: null, relation: "corrected_by" }];
  const second = createCorrection(already, "FT TESTFT1/7", "c2", NOW, TODAY);
  assert.equal(second.ok, false);
  assert.equal(second.ok ? "" : second.reasons[0], "Este documento já tem uma correcção.");
  assert.equal(createCorrection(issued("r", "FT A/1"), "  ", "c", NOW, TODAY).ok, false);
});

test("duplicar uma correcção não leva a ligação ao rejeitado", () => {
  const r = createCorrection(issued("rej", "FT TESTFT1/7"), "FT TESTFT1/7", "cor", NOW, TODAY);
  assert.ok(r.ok);
  const copy = cloneDocument(r.value.correction, "copy", NOW, TODAY);
  assert.equal(copy.draft.correction, undefined);
});

test("emitida a correcção, o rejeitado fica a apontar para o número dela", () => {
  const rejected = issued("rej", "FT TESTFT1/7");
  const r = createCorrection(rejected, "FT TESTFT1/7", "cor", NOW, TODAY);
  assert.ok(r.ok);
  const correctionIssued: StoredDocument = { ...r.value.correction, status: "issued", number: "FT TESTFT1/8", series: "FT TESTFT1", sequence: 8, issuedAt: LATER };
  const [changed] = issueEffects(correctionIssued, [r.value.rejected, correctionIssued], LATER);
  assert.equal(changed.id, "rej");
  assert.deepEqual(changed.links.filter((l) => l.relation === "corrected_by"), [{ id: "cor", type: "invoice", number: "FT TESTFT1/8", relation: "corrected_by" }]);
  assert.equal(changed.history.at(-1)?.detail, "Corrigido por FT TESTFT1/8");
});

test("para a AGT: a correcção sai com documentStatus C e o número do rejeitado; sem ele, não sai", () => {
  const r = createCorrection(issued("rej", "FT TESTFT1/7"), "FT TESTFT1/7", "cor", NOW, TODAY);
  assert.ok(r.ok);
  const doc: StoredDocument = {
    ...r.value.correction,
    status: "issued",
    number: "FT TESTFT1/8",
    series: "FT TESTFT1",
    sequence: 8,
    issuedAt: LATER,
    totals: issuanceTotals([toLineInput(line)], TODAY).totals,
  };
  const ok = convertStoredDocument({ document: doc, agtDocumentNo: "FT TESTFT1/8", issuedAt: LATER, rejectedAgtDocumentNo: "FT TESTFT1/7" });
  assert.ok(ok.ok, ok.ok ? "" : ok.problems.map((p) => p.code).join());
  assert.equal(ok.document.documentStatus, "C");
  assert.equal(ok.document.rejectedDocumentNo, "FT TESTFT1/7");

  // O rejeitado não está rejeitado (o servidor dá nulo) ou não tem número: recusa, nunca sai como normal.
  const missing = convertStoredDocument({ document: doc, agtDocumentNo: "FT TESTFT1/8", issuedAt: LATER, rejectedAgtDocumentNo: null });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.ok ? [] : missing.problems.map((p) => p.code), ["correction_reference_missing"]);

  // Um documento normal continua a sair com N, mesmo que alguém passe um número de rejeitado.
  const normal = convertStoredDocument({ document: issued("n", "FT TESTFT1/9"), agtDocumentNo: "FT TESTFT1/9", issuedAt: NOW, rejectedAgtDocumentNo: "FT TESTFT1/7" });
  assert.ok(normal.ok);
  assert.equal(normal.document.documentStatus, "N");
  assert.equal("rejectedDocumentNo" in normal.document, false);
});

test("informação fiscal: o botão Corrigir só aparece no rejeitado sem correcção e a quem pode corrigir", () => {
  const rows = (patch: object) => ({ document: { agtState: "rejected", agtDocumentNo: "FT TESTFT1/7", environment: "homologation" }, submissions: [], ...patch });
  assert.equal(buildFiscalInfo(rows({ mayCorrect: true }))!.canCorrect, true);
  assert.equal(buildFiscalInfo(rows({ mayCorrect: false }))!.canCorrect, false);
  assert.equal(buildFiscalInfo(rows({}))!.canCorrect, false);
  const corrected = buildFiscalInfo(rows({ mayCorrect: true, correctedBy: { id: "cor", number: null } }))!;
  assert.equal(corrected.canCorrect, false);
  assert.deepEqual(corrected.correctedBy, { id: "cor", number: null });
  const validated = buildFiscalInfo({ document: { agtState: "validated", agtDocumentNo: "FT TESTFT1/8", environment: "homologation" }, submissions: [], mayCorrect: true, corrects: { id: "rej", agtDocumentNo: "FT TESTFT1/7" } })!;
  assert.equal(validated.canCorrect, false);
  assert.deepEqual(validated.corrects, { id: "rej", agtDocumentNo: "FT TESTFT1/7" });
});
