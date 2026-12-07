// Emissão fiscal com número da AGT (F4 parte 2, D-41): quando abre, o que o browser e o servidor bloqueiam e o
// que o editor exige. Puro, sem base nem rede. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agtIssueEnvironment, trialTenantIds } from "../../src/modules/agt/emission/issue-mode.ts";
import { FISCAL_ISSUE_BLOCKED, issueBlockers, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { assignAgtNumber, documentChangeErrors } from "../../src/modules/documents/domain/persistence.ts";
import { newLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { AGT_FREE_LINE, validateForAgt } from "../../src/modules/invoicing/domain/validate.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import type { Customer } from "../../src/modules/customers/types.ts";

const HOMOLOGATION = {
  AGT_ENVIRONMENT: "homologation",
  AGT_BASE_URL: "https://agt-falsa.invalid",
  AGT_USERNAME: "teste",
  AGT_PASSWORD: "teste",
  AGT_SOFTWARE_VALIDATION_NUMBER: "TEST-0",
  AGT_SOFTWARE_PRIVATE_KEY_PATH: "/nao/usado.pem",
  AGT_SIGNATURE_VERSION: "1",
  AGT_TRIAL_TENANT_IDS: " org-ensaio , org-outra ",
};
const TODAY = "2026-12-07";
const NOW = "2026-12-07T10:00:00.000Z";

const draft = (type: DocumentTypeCode, patch: Partial<InvoiceDraft> = {}): InvoiceDraft =>
  ({
    documentType: type,
    seriesId: "s",
    customer: { id: "c", name: "Cliente", taxId: "", country: "Angola" } as Customer,
    issueDate: TODAY,
    dueDate: TODAY,
    paymentTermId: "net30",
    paymentMethodId: "bank_transfer",
    currency: "AOA",
    notes: "",
    lines: [],
    ...patch,
  }) as InvoiceDraft;

test("abre só em homologação, só para as empresas da lista e nunca com NODE_ENV=production", () => {
  assert.deepEqual(trialTenantIds(HOMOLOGATION), ["org-ensaio", "org-outra"]);
  assert.equal(agtIssueEnvironment(HOMOLOGATION, "org-ensaio"), "homologation");
  assert.equal(agtIssueEnvironment(HOMOLOGATION, "org-qualquer"), null);
  assert.equal(agtIssueEnvironment({ ...HOMOLOGATION, AGT_TRIAL_TENANT_IDS: "" }, "org-ensaio"), null);
  assert.equal(agtIssueEnvironment({ ...HOMOLOGATION, NODE_ENV: "production" }, "org-ensaio"), null);
  // Desligado (a produção), mock e configuração incompleta: bloqueado.
  assert.equal(agtIssueEnvironment({ AGT_TRIAL_TENANT_IDS: "org-ensaio" }, "org-ensaio"), null);
  assert.equal(agtIssueEnvironment({ AGT_ENVIRONMENT: "mock", AGT_TRIAL_TENANT_IDS: "org-ensaio" }, "org-ensaio"), null);
  assert.equal(agtIssueEnvironment({ AGT_ENVIRONMENT: "homologation", AGT_TRIAL_TENANT_IDS: "org-ensaio" }, "org-ensaio"), null);
});

test("bloqueios: sem a emissão aberta, como hoje; aberta, só os tipos que saem para a AGT", () => {
  const ctx = { all: [], today: TODAY, companyErrors: [] };
  const doc = (type: DocumentTypeCode) => newDocument("d", draft(type), NOW);
  assert.deepEqual(issueBlockers(doc("invoice"), ctx), [FISCAL_ISSUE_BLOCKED]);
  for (const type of ["invoice", "invoice_receipt", "credit_note", "debit_note", "advance_invoice", "global_invoice"] as const) {
    assert.deepEqual(issueBlockers(doc(type), { ...ctx, fiscalIssue: true }), [], type);
  }
  for (const type of ["receipt", "self_billing"] as const) {
    assert.deepEqual(issueBlockers(doc(type), { ...ctx, fiscalIssue: true }), [FISCAL_ISSUE_BLOCKED], type);
  }
  assert.deepEqual(issueBlockers(doc("proforma"), ctx), []);
});

test("servidor: o número da AGT passa a ser o do documento, e o histórico acompanha", () => {
  const before = newDocument("d", draft("invoice"), NOW);
  const issuedLocally = {
    ...before,
    status: "issued" as const,
    series: "FT 2026",
    sequence: 1,
    number: "FT 2026/1",
    issuedAt: NOW,
    history: [...before.history, { at: NOW, action: "issued" as const, actor: "x", detail: "FT 2026/1" }],
  };
  const agt = { series: "FT TESTFT1", sequence: 7 };
  const numbered = assignAgtNumber(issuedLocally, agt);
  assert.equal(numbered.number, "FT TESTFT1/7");
  assert.equal(numbered.series, "FT TESTFT1");
  assert.equal(numbered.sequence, 7);
  assert.equal(numbered.history.at(-1)?.detail, "FT TESTFT1/7");
  assert.deepEqual(documentChangeErrors(before, numbered, { seriesDocs: [], today: TODAY, companyErrors: [], agt }), []);
  // Sem o número da AGT, a mesma emissão continua bloqueada.
  assert.deepEqual(documentChangeErrors(before, issuedLocally, { seriesDocs: [], today: TODAY, companyErrors: [] }), [FISCAL_ISSUE_BLOCKED]);
  // Data anterior à do último documento da série da AGT: recusa.
  const later = { ...numbered, id: "e", draft: { ...numbered.draft, issueDate: "2026-12-08" } };
  const errors = documentChangeErrors(before, numbered, { seriesDocs: [later], today: TODAY, companyErrors: [], agt: { ...agt, sequence: 8 } });
  assert.ok(errors[0]?.includes("não pode ser anterior"), errors.join());
});

test("editor com a emissão aberta: artigo do catálogo, tipo de operação e cliente de Angola", () => {
  const item = { id: "i", code: "A1", type: "service" as const, name: "Serviço", unit: "serviço", unitPrice: "100", taxRuleId: "IVA-RATE-01" };
  const catalogLine = newLine("l1", item);
  const free = { ...newLine("l2"), description: "Escrito à mão", unitPrice: "100" };
  const e = validateForAgt(draft("invoice", { lines: [catalogLine, free] }));
  assert.equal(e.lineErrors.l1, undefined);
  assert.deepEqual(e.lineErrors.l2, { description: AGT_FREE_LINE, operationType: "Escolha o tipo de operação." });
  const foreign = validateForAgt(draft("invoice", { customer: { id: "c", name: "Cliente", taxId: "", country: "Portugal" } as Customer, lines: [catalogLine] }));
  assert.equal(foreign.customer, "Para a AGT, por agora só clientes de Angola.");
  // A pró-forma não sai para a AGT: nada a exigir.
  assert.deepEqual(validateForAgt(draft("proforma", { lines: [free] })), { lineErrors: {} });
});
