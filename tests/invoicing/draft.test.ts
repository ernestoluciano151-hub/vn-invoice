import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialDraft, draftReducer } from "../../src/modules/invoicing/domain/draft.ts";
import { countErrors, validateDraft } from "../../src/modules/invoicing/domain/validate.ts";
import { CONFIGURED_TAX_RATES } from "../../src/modules/invoicing/config/tax-rates.ts";
import { addDaysIso, isValidIsoDate, todayInLuanda } from "../../src/modules/invoicing/config/commercial-terms.ts";

const draft = () => createInitialDraft("2026-10-29", "s1", "l1");
const demoCustomer = {
  id: "c1", name: "Cliente de teste", taxId: "", email: "", phone: "", address: "",
  municipality: "", province: "", country: "Angola",
};

test("rascunho inicial: AOA, uma linha, vencimento a 30 dias", () => {
  const d = draft();
  assert.equal(d.currency, "AOA");
  assert.equal(d.lines.length, 1);
  assert.equal(d.dueDate, "2026-11-28");
});

test("linhas: adicionar e remover", () => {
  let d = draftReducer(draft(), { type: "addLine", key: "l2" });
  assert.deepEqual(d.lines.map((l) => l.key), ["l1", "l2"]);
  d = draftReducer(d, { type: "removeLine", key: "l1" });
  assert.deepEqual(d.lines.map((l) => l.key), ["l2"]);
});

test("catálogo substitui a linha vazia inicial", () => {
  const d = draftReducer(draft(), {
    type: "addCatalogItems",
    items: [{ key: "k", item: { id: "p", code: "P1", type: "service", name: "Serviço", unit: "h", unitPrice: "1500.5" } }],
  });
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0].unitPrice, "1500,5");
});

test("condições: mudar a data ou o prazo recalcula o vencimento", () => {
  let d = draftReducer(draft(), { type: "setPaymentTerm", termId: "net15" });
  assert.equal(d.dueDate, "2026-11-13");
  d = draftReducer(d, { type: "setIssueDate", issueDate: "2026-12-31" });
  assert.equal(d.dueDate, "2027-01-15");
});

test("validação: rascunho vazio tem erros; preenchido não tem", () => {
  const empty = validateDraft(draft(), CONFIGURED_TAX_RATES);
  assert.ok(empty.customer);
  assert.ok(empty.lineErrors.l1.description);
  assert.ok(empty.lineErrors.l1.unitPrice);

  let d = draftReducer(draft(), { type: "setCustomer", customer: demoCustomer });
  d = draftReducer(d, { type: "updateLine", key: "l1", patch: { description: "Serviço", unitPrice: "1000" } });
  assert.equal(countErrors(validateDraft(d, CONFIGURED_TAX_RATES)), 0);
});

test("validação: quantidade, desconto, datas e tipo indisponível", () => {
  let d = draftReducer(draft(), { type: "updateLine", key: "l1", patch: { quantity: "0", discountPercent: "150" } });
  d = draftReducer(d, { type: "set", patch: { dueDate: "2026-01-01", documentType: "credit_note" } });
  const e = validateDraft(d, CONFIGURED_TAX_RATES);
  assert.ok(e.lineErrors.l1.quantity);
  assert.ok(e.lineErrors.l1.discountPercent);
  assert.ok(e.dueDate);
  assert.ok(e.documentType);
});

test("validação: datas impossíveis são rejeitadas", () => {
  const d = draftReducer(draft(), { type: "set", patch: { issueDate: "2026-02-30" } });
  assert.ok(validateDraft(d, CONFIGURED_TAX_RATES).issueDate);
  assert.equal(isValidIsoDate("2028-02-29"), true);
  assert.equal(isValidIsoDate("2026-02-29"), false);
});

test("datas: soma de dias e data de Luanda", () => {
  assert.equal(addDaysIso("2026-02-27", 2), "2026-03-01");
  assert.equal(todayInLuanda(new Date("2026-10-28T23:30:00Z")), "2026-10-29"); // UTC+1
});
