import { test } from "node:test";
import assert from "node:assert/strict";
import { cancelDocument, issueDocument, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import {
  NUMBER_TAKEN,
  assignNumber,
  documentChangeErrors,
  followRenumber,
  requiredDocumentPermission,
  withServerHistory,
} from "../../src/modules/documents/domain/persistence.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import type { InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";

const TODAY = "2026-11-03";
const NOW = "2026-11-03T10:00:00.000Z";
const draft = (type = "proforma", issueDate = TODAY) => ({ documentType: type, issueDate, lines: [], customer: null }) as unknown as InvoiceDraft;
const ctx = { seriesDocs: [] as StoredDocument[], today: TODAY, companyErrors: [] as string[] };

function issued(id: string, seriesDocs: StoredDocument[] = []): StoredDocument {
  const r = issueDocument(newDocument(id, draft(), NOW), { all: seriesDocs, today: TODAY, now: NOW, companyErrors: [], company: null as never, totals: null as never });
  assert.ok(r.ok);
  return r.value;
}

test("um documento novo entra só como rascunho", () => {
  assert.deepEqual(documentChangeErrors(undefined, newDocument("d1", draft(), NOW), ctx), []);
  assert.equal(documentChangeErrors(undefined, issued("d1"), ctx).length, 1);
});

test("emitir: aceita o número seguinte e recusa um número fora de ordem", () => {
  const before = newDocument("d1", draft(), NOW);
  assert.deepEqual(documentChangeErrors(before, issued("d1"), ctx), []);
  const taken = issued("d0");
  assert.deepEqual(documentChangeErrors(before, issued("d1"), { ...ctx, seriesDocs: [taken] }), [NUMBER_TAKEN]);
});

test("emitir: o servidor repete os bloqueios do browser (factura, dados da empresa, data futura)", () => {
  const invoice = newDocument("f1", draft("invoice"), NOW);
  const forged: StoredDocument = { ...invoice, status: "issued", series: "FT 2026", sequence: 1, number: "FT 2026/1" };
  assert.ok(documentChangeErrors(invoice, forged, ctx)[0]);
  assert.ok(documentChangeErrors(newDocument("d1", draft(), NOW), issued("d1"), { ...ctx, companyErrors: ["NIF"] })[0].includes("NIF"));
  const future = newDocument("d2", draft("proforma", "2026-11-04"), NOW);
  assert.ok(documentChangeErrors(future, { ...future, status: "issued", series: "PP 2026", sequence: 1, number: "PP 2026/1" }, ctx).length > 0);
});

test("um documento emitido não volta a rascunho e um anulado não volta a valer", () => {
  const doc = issued("d1");
  assert.equal(documentChangeErrors(doc, { ...doc, status: "draft" }, ctx).length, 1);
  const cancelled = cancelDocument(doc, "Proposta recusada pelo cliente", NOW);
  assert.ok(cancelled.ok);
  assert.deepEqual(documentChangeErrors(doc, cancelled.value, ctx), []);
  assert.equal(documentChangeErrors(cancelled.value, { ...cancelled.value, status: "issued" }, ctx).length, 1);
  assert.equal(documentChangeErrors(newDocument("d3", draft(), NOW), { ...newDocument("d3", draft(), NOW), status: "cancelled" }, ctx).length, 1);
});

test("o número é do servidor: quem chega depois recebe o seguinte, com o histórico e as ligações a acompanhar", () => {
  const first = issued("d1");
  const late = issued("d2");
  assert.equal(late.number, "PP 2026/1");
  const fixed = assignNumber(late, [first]);
  assert.equal(fixed.number, "PP 2026/2");
  assert.equal(fixed.sequence, 2);
  assert.equal(fixed.history.at(-1)?.detail, "PP 2026/2");
  assert.equal(assignNumber(first, []), first);

  const related: StoredDocument = {
    ...newDocument("r1", draft(), NOW),
    links: [{ id: "d2", type: "proforma", number: "PP 2026/1", relation: "converted_from" }],
    history: [{ at: NOW, action: "comment", actor: "x", detail: "Ligado a PP 2026/1 (não a PP 2026/12)" }],
  };
  const moved = followRenumber(related, { id: "d2", from: "PP 2026/1", to: "PP 2026/2", at: NOW });
  assert.equal(moved.links[0].number, "PP 2026/2");
  assert.equal(moved.history[0].detail, "Ligado a PP 2026/2 (não a PP 2026/12)");
});

test("a permissão pedida segue a alteração", () => {
  const d = newDocument("d1", draft(), NOW);
  assert.deepEqual(requiredDocumentPermission(undefined, d), { resource: "invoice", action: "create" });
  assert.deepEqual(requiredDocumentPermission(d, issued("d1")), { resource: "invoice", action: "issue" });
  const c = cancelDocument(issued("d1"), "Proposta recusada pelo cliente", NOW);
  assert.ok(c.ok);
  assert.deepEqual(requiredDocumentPermission(issued("d1"), c.value), { resource: "invoice", action: "cancel" });
  const receipt = { ...d, type: "receipt" as const };
  assert.deepEqual(requiredDocumentPermission(undefined, receipt), { resource: "payment", action: "register" });
});

test("o histórico é do servidor: eventos antigos ficam como estavam e os novos levam o nome da sessão", () => {
  const before = newDocument("d1", draft(), NOW);
  const after = issued("d1");
  const forged: StoredDocument = {
    ...after,
    history: [{ ...after.history[0], actor: "Outra pessoa", detail: "reescrito" }, ...after.history.slice(1)],
  };
  const saved = withServerHistory(before, forged, "Ana Teste");
  assert.deepEqual(saved.history[0], before.history[0]);
  assert.equal(saved.history.length, after.history.length);
  assert.ok(saved.history.slice(before.history.length).every((e) => e.actor === "Ana Teste"));
  // Um browser que perdeu eventos não os apaga.
  assert.deepEqual(withServerHistory(after, { ...after, history: [] }, "Ana Teste").history, after.history);
});
