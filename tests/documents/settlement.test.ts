/**
 * Notas de crédito e de débito, recibos, adiantamentos e factura global.
 * A emissão fiscal continua bloqueada (FISCAL_ISSUE_BLOCKED), por isso os
 * documentos «emitidos» destes testes são construídos à mão.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialDraft, draftReducer, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { countErrors, mergeErrors, toLineInput, validateDraft } from "../../src/modules/invoicing/domain/validate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import { EMPTY_CUSTOMER, type Customer } from "../../src/modules/customers/types.ts";
import { FISCAL_ISSUE_BLOCKED, cancelDocument, issueBlockers, newDocument, seriesFor } from "../../src/modules/documents/domain/lifecycle.ts";
import { openDocumentsFor, settlement, settlementView } from "../../src/modules/documents/domain/settlement.ts";
import { adjustmentBlockers, createAdjustment, remainingToCredit, validateAdjustment } from "../../src/modules/documents/domain/adjustments.ts";
import { cancelReceipt, newReceipt, receiptTotal, updateReceipt, validateReceipt } from "../../src/modules/documents/domain/receipts.ts";
import { afterIssue, availableAdvances, validateAdvances } from "../../src/modules/documents/domain/related.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";

const TODAY = "2026-11-01";
const NOW = "2026-11-01T12:00:00.000Z";
const RATES = documentTaxRates(TODAY, TODAY);

const bexaltec: Customer = { ...EMPTY_CUSTOMER, id: "c1", name: "Bexaltec, Lda", taxId: "5003057992" };
const other: Customer = { ...EMPTY_CUSTOMER, id: "c2", name: "Outro, Lda", taxId: "5000000009" };

let seq = 0;
const key = () => `k${++seq}`;

function draftOf(type: DocumentTypeCode, customer: Customer, lines: { qty: string; price: string; tax?: string; code?: string }[], issueDate = "2026-10-20"): InvoiceDraft {
  const d = createInitialDraft(issueDate, "auto", "tmp", { documentType: type, paymentTermId: "net30" });
  return {
    ...d,
    customer,
    lines: lines.map((l, i) => ({
      key: `L${i + 1}`,
      catalogItemId: null,
      code: l.code ?? "",
      description: `Linha ${i + 1}`,
      unit: "un",
      quantity: l.qty,
      unitPrice: l.price,
      discountPercent: "0",
      taxRateId: l.tax ?? "IVA-RATE-01",
      exemptionCode: l.tax === "IVA-ISENTO" ? "M02" : null,
    })),
  };
}

/** Documento emitido construído à mão (a emissão fiscal real está bloqueada). */
function issuedDoc(id: string, draft: InvoiceDraft, sequence = 1): StoredDocument {
  const doc = newDocument(id, draft, NOW);
  const series = seriesFor(draft.documentType, draft.issueDate);
  return {
    ...doc,
    status: "issued",
    series,
    sequence,
    number: `${series}/${sequence}`,
    totals: calculateDocument(draft.lines.map(toLineInput), RATES),
    issuedAt: NOW,
  };
}

/** Emite à mão um rascunho (nota ou recibo) já preparado. */
function issueByHand(doc: StoredDocument, sequence = 1): StoredDocument {
  const series = seriesFor(doc.type, doc.draft.issueDate);
  const totals =
    doc.type === "receipt"
      ? { lines: [], subtotal: "0", discountTotal: "0", netTotal: "0", taxTotal: "0", total: receiptTotal(doc.payment), taxes: [] }
      : calculateDocument(doc.draft.lines.map(toLineInput), RATES);
  return { ...doc, status: "issued", series, sequence, number: `${series}/${sequence}`, totals, issuedAt: NOW };
}

// FT: 2 × 100 000 com IVA 14% + 1 × 140 000 isento = 368 000
const invoice = () => issuedDoc("ft1", draftOf("invoice", bexaltec, [{ qty: "2", price: "100000" }, { qty: "1", price: "140000", tax: "IVA-ISENTO" }]));

test("séries locais dos tipos novos", () => {
  assert.equal(seriesFor("credit_note", TODAY), "NC 2026");
  assert.equal(seriesFor("debit_note", TODAY), "ND 2026");
  assert.equal(seriesFor("receipt", TODAY), "RG 2026");
  assert.equal(seriesFor("advance_invoice", TODAY), "FA 2026");
  assert.equal(seriesFor("global_invoice", TODAY), "FG 2026");
});

test("a emissão de notas, recibos, adiantamentos e factura global continua bloqueada", () => {
  for (const type of ["credit_note", "debit_note", "receipt", "advance_invoice", "global_invoice"] as const) {
    const doc = newDocument("x", draftOf(type, bexaltec, [{ qty: "1", price: "1000" }], TODAY), NOW);
    assert.deepEqual(issueBlockers(doc, { all: [], today: TODAY, companyErrors: [] }), [FISCAL_ISSUE_BLOCKED]);
  }
});

test("saldo: total, creditado, pago e em aberto", () => {
  const ft = invoice();
  assert.deepEqual(settlement(ft, [ft]), { total: "368000.00", credited: "0.00", paid: "0.00", open: "368000.00", status: "unpaid" });
  assert.equal(settlementView(ft, [ft], TODAY)?.label, "Por pagar");
  assert.equal(settlementView(ft, [ft], "2026-12-31")?.label, "Vencida");
});

test("nota de crédito: nasce da factura, com as linhas, ligada e com menção", () => {
  const ft = invoice();
  const r = createAdjustment(ft, "credit_note", "nc1", NOW, TODAY, [ft], key);
  assert.ok(r.ok);
  const { adjustment: nc, origin } = r.value;
  assert.equal(nc.type, "credit_note");
  assert.equal(nc.status, "draft");
  assert.equal(nc.draft.lines.length, 2);
  assert.deepEqual(nc.draft.lines.map((l) => l.originLineKey), ["L1", "L2"]);
  assert.equal(nc.draft.origin?.number, "FT 2026/1");
  assert.equal(nc.draft.origin?.mention, "rectificação");
  assert.deepEqual(nc.links, [{ id: "ft1", type: "invoice", number: "FT 2026/1", relation: "adjusts" }]);
  assert.ok(origin.links.some((l) => l.id === "nc1" && l.relation === "adjusted_by"));
  // O documento de origem não muda de conteúdo.
  assert.deepEqual(origin.draft, ft.draft);
  assert.equal(origin.status, "issued");
});

test("nota de crédito: motivo obrigatório e limites por linha", () => {
  const ft = invoice();
  const r = createAdjustment(ft, "credit_note", "nc1", NOW, TODAY, [ft], key);
  assert.ok(r.ok);
  const all = [r.value.origin, r.value.adjustment];
  let d = r.value.adjustment.draft;

  let e = validateAdjustment(d, all, "nc1");
  assert.ok(e.reason, "sem motivo");

  d = { ...d, origin: { ...d.origin!, reason: "Devolução de uma unidade" } };
  assert.equal(countErrors(mergeErrors(validateDraft(d, RATES), validateAdjustment(d, all, "nc1"))), 0);

  const [l1] = d.lines;
  d = { ...d, lines: d.lines.map((l) => (l.key === l1.key ? { ...l, quantity: "3" } : l)) };
  e = validateAdjustment(d, all, "nc1");
  assert.match(e.lineErrors?.[l1.key]?.quantity ?? "", /só tem 2/);

  d = { ...d, lines: d.lines.map((l) => (l.key === l1.key ? { ...l, quantity: "2", unitPrice: "150000" } : l)) };
  e = validateAdjustment(d, all, "nc1");
  assert.match(e.lineErrors?.[l1.key]?.unitPrice ?? "", /Passa o que falta creditar/);

  d = { ...d, lines: d.lines.map((l) => (l.key === l1.key ? { ...l, unitPrice: "100000", taxRateId: "IVA-ISENTO" } : l)) };
  assert.ok(validateAdjustment(d, all, "nc1").lineErrors?.[l1.key]?.taxRateId);
});

test("nota de crédito: anulação exige creditar tudo; rectificação aceita parte", () => {
  const ft = invoice();
  const r = createAdjustment(ft, "credit_note", "nc1", NOW, TODAY, [ft], key);
  assert.ok(r.ok);
  const all = [r.value.origin, r.value.adjustment];
  const base = { ...r.value.adjustment.draft, origin: { ...r.value.adjustment.draft.origin!, reason: "Factura emitida por engano" } };

  const full = { ...base, origin: { ...base.origin, mention: "anulação" as const } };
  assert.equal(validateAdjustment(full, all, "nc1").lines, undefined);

  const partial = { ...full, lines: full.lines.slice(0, 1) };
  assert.match(validateAdjustment(partial, all, "nc1").lines ?? "", /Na anulação credita-se tudo/);
  assert.equal(validateAdjustment({ ...partial, origin: { ...partial.origin, mention: "rectificação" as const } }, all, "nc1").lines, undefined);
});

test("nota de crédito emitida: reduz o saldo, regista na origem e limita a seguinte", () => {
  const ft = invoice();
  const r = createAdjustment(ft, "credit_note", "nc1", NOW, TODAY, [ft], key);
  assert.ok(r.ok);
  const draft = r.value.adjustment.draft;
  const one = { ...r.value.adjustment, draft: { ...draft, origin: { ...draft.origin!, reason: "Devolução" }, lines: [{ ...draft.lines[0], quantity: "1" }] } };
  const nc = issueByHand(one);
  const [final, ...changed] = afterIssue(nc, [r.value.origin, one], NOW);
  assert.equal(final.number, "NC 2026/1");
  const origin = changed.find((d) => d.id === "ft1")!;
  assert.equal(origin.history.at(-1)?.action, "credited");
  assert.match(origin.history.at(-1)?.detail ?? "", /NC 2026\/1 \(rectificação\): 114\s000,00\sKz/);
  assert.ok(origin.links.some((l) => l.relation === "adjusted_by" && l.number === "NC 2026/1"));

  const all = [origin, final];
  const s = settlement(origin, all);
  assert.equal(s.credited, "114000.00");
  assert.equal(s.open, "254000.00");

  const left = remainingToCredit(origin, all);
  assert.equal(left.get("L1")?.quantity.toString(), "1");
  assert.equal(left.get("L1")?.base.toFixed(2), "100000.00");

  // A segunda nota já só traz o que falta.
  const second = createAdjustment(origin, "credit_note", "nc2", NOW, TODAY, all, key);
  assert.ok(second.ok);
  assert.equal(second.value.adjustment.draft.lines[0].quantity, "1");
});

test("factura toda creditada: estado Creditada e sem nova nota de crédito", () => {
  const ft = invoice();
  const r = createAdjustment(ft, "credit_note", "nc1", NOW, TODAY, [ft], key);
  assert.ok(r.ok);
  const d = r.value.adjustment.draft;
  const nc = issueByHand({ ...r.value.adjustment, draft: { ...d, origin: { ...d.origin!, mention: "anulação", reason: "Emitida por engano" } } });
  const all = [r.value.origin, nc];
  assert.equal(settlement(r.value.origin, all).status, "credited");
  assert.deepEqual(adjustmentBlockers(r.value.origin, "credit_note", all), ["Este documento já foi todo creditado."]);
});

test("nota de débito: origem e motivo obrigatórios, linhas livres, mesmo cliente", () => {
  const ft = invoice();
  const r = createAdjustment(ft, "debit_note", "nd1", NOW, TODAY, [ft], key);
  assert.ok(r.ok);
  const nd = r.value.adjustment;
  assert.equal(nd.draft.lines.length, 0);
  assert.equal(nd.draft.origin?.mention, null);
  const all = [r.value.origin, nd];
  assert.ok(validateAdjustment(nd.draft, all, "nd1").reason);
  const withOther = { ...nd.draft, customer: other, origin: { ...nd.draft.origin!, reason: "Portes de envio" } };
  assert.match(validateAdjustment(withOther, all, "nd1").origin ?? "", /cliente/);
});

test("documentos que não aceitam notas: pró-forma, rascunho e recibo", () => {
  const pp = issuedDoc("pp1", draftOf("proforma", bexaltec, [{ qty: "1", price: "1000" }]));
  assert.match(adjustmentBlockers(pp, "credit_note", [pp])[0], /não aceita/);
  const draft = newDocument("d1", draftOf("invoice", bexaltec, [{ qty: "1", price: "1000" }]), NOW);
  assert.match(adjustmentBlockers(draft, "debit_note", [draft])[0], /documento emitido/);
});

test("recibo: várias facturas do mesmo cliente, pagamento parcial e limites", () => {
  const ft1 = invoice();
  const ft2 = issuedDoc("ft2", draftOf("invoice", bexaltec, [{ qty: "1", price: "50000", tax: "IVA-ISENTO" }], "2026-10-25"), 2);
  const ftOther = issuedDoc("ft3", draftOf("invoice", other, [{ qty: "1", price: "1000" }]), 3);
  const all = [ft1, ft2, ftOther];

  const open = openDocumentsFor(bexaltec, all);
  assert.deepEqual(open.map((o) => o.doc.id), ["ft1", "ft2"]);

  const rg = newReceipt(
    "rg1",
    {
      customer: bexaltec,
      issueDate: TODAY,
      notes: "",
      payment: {
        mechanism: "TB",
        allocations: [
          { documentId: "ft1", number: "FT 2026/1", amount: "100000.00" },
          { documentId: "ft2", number: "FT 2026/2", amount: "50000.00" },
        ],
      },
    },
    NOW,
  );
  assert.equal(rg.type, "receipt");
  assert.equal(receiptTotal(rg.payment), "150000.00");
  assert.deepEqual(validateReceipt(rg, [...all, rg], TODAY), { form: [], allocations: {} });

  // Mais do que está em aberto, de outro cliente e com data no futuro.
  const bad = updateReceipt(
    rg,
    {
      customer: bexaltec,
      issueDate: "2026-11-05",
      notes: "",
      payment: {
        mechanism: "TB",
        allocations: [
          { documentId: "ft2", number: "FT 2026/2", amount: "60000" },
          { documentId: "ft3", number: "FT 2026/3", amount: "100" },
        ],
      },
    },
    NOW,
  );
  assert.ok(bad.ok);
  const e = validateReceipt(bad.value, [...all, bad.value], TODAY);
  assert.ok(e.form.some((m) => m.includes("posterior a hoje")));
  assert.match(e.allocations.ft2, /Está em aberto 50\s000,00\sKz/);
  assert.equal(e.allocations.ft3, "É de outro cliente.");
});

test("recibo emitido: pagamento no histórico, estado da factura e anulação com motivo", () => {
  const ft = invoice();
  const rg = newReceipt(
    "rg1",
    { customer: bexaltec, issueDate: TODAY, notes: "", payment: { mechanism: "NU", allocations: [{ documentId: "ft1", number: "FT 2026/1", amount: "68000" }] } },
    NOW,
  );
  const issued = issueByHand(rg);
  const [receipt, paidFt] = afterIssue(issued, [ft, rg], NOW);
  assert.deepEqual(receipt.links, [{ id: "ft1", type: "invoice", number: "FT 2026/1", relation: "settles" }]);
  assert.equal(paidFt.history.at(-1)?.action, "payment_registered");
  assert.match(paidFt.history.at(-1)?.detail ?? "", /RG 2026\/1: 68\s000,00\sKz\. Fica em aberto 300\s000,00\sKz\./);

  let all = [paidFt, receipt];
  assert.equal(settlement(paidFt, all).status, "partially_paid");
  assert.equal(settlementView(paidFt, all, TODAY)?.label, "Paga em parte");

  // Ordem segura: com recibo emitido, a nota de crédito espera pela anulação do recibo.
  assert.match(adjustmentBlockers(paidFt, "credit_note", all)[0], /Anule primeiro o recibo/);
  assert.deepEqual(adjustmentBlockers(paidFt, "debit_note", all), []);

  assert.equal(cancelReceipt(receipt, "x", NOW, all).ok, false);
  assert.equal(cancelDocument(receipt, "Valor errado", NOW).ok, false);
  const c = cancelReceipt(receipt, "Valor lançado errado", NOW, all);
  assert.ok(c.ok);
  assert.equal(c.value.receipt.status, "cancelled");
  assert.equal(c.value.settled[0].history.at(-1)?.action, "payment_cancelled");
  all = [c.value.settled[0], c.value.receipt];
  assert.equal(settlement(c.value.settled[0], all).status, "unpaid");
  assert.deepEqual(adjustmentBlockers(c.value.settled[0], "credit_note", all), []);
});

test("recibo que paga tudo: factura Paga; factura-recibo já nasce paga", () => {
  const ft = invoice();
  const rg = issueByHand(
    newReceipt("rg1", { customer: bexaltec, issueDate: TODAY, notes: "", payment: { mechanism: "TB", allocations: [{ documentId: "ft1", number: "FT 2026/1", amount: "368000" }] } }, NOW),
  );
  assert.equal(settlement(ft, [ft, rg]).status, "paid");
  assert.equal(openDocumentsFor(bexaltec, [ft, rg]).length, 0);

  const fr = issuedDoc("fr1", draftOf("invoice_receipt", bexaltec, [{ qty: "1", price: "1000" }]));
  assert.equal(settlement(fr, [fr]).status, "paid");
  assert.equal(settlementView(fr, [fr], TODAY), null);
});

test("factura global: período e data da operação em cada linha", () => {
  let d = draftOf("invoice", bexaltec, [{ qty: "1", price: "1000" }], "2026-10-31");
  d = draftReducer(d, { type: "setDocumentType", documentType: "global_invoice" });
  assert.deepEqual(d.period, { start: "2026-10-01", end: "2026-10-31" });
  assert.equal(d.lines[0].operationDate, "2026-10-31");
  assert.equal(validateDraft(d, RATES).period, undefined);

  d = draftReducer(d, { type: "addLine", key: "n1", taxRateId: "IVA-RATE-01" });
  assert.equal(d.lines[1].operationDate, "2026-10-31");

  d = { ...d, period: { start: "2026-10-01", end: "2026-11-15" } };
  assert.match(validateDraft(d, RATES).period ?? "", /depois da data de emissão/);
  d = { ...d, period: { start: "2026-10-10", end: "2026-10-20" } };
  assert.equal(validateDraft(d, RATES).lineErrors.L1?.operationDate, "Fora do período da factura.");

  // Começar já como factura global também traz o período e as datas.
  const fresh = createInitialDraft("2026-10-31", "auto", "f1", { documentType: "global_invoice" });
  assert.deepEqual(fresh.period, { start: "2026-10-01", end: "2026-10-31" });
  assert.equal(fresh.lines[0].operationDate, "2026-10-31");

  // Voltar a factura normal tira o período e as datas das linhas.
  d = draftReducer(d, { type: "setDocumentType", documentType: "invoice" });
  assert.equal(d.period, undefined);
  assert.equal(d.lines[0].operationDate, undefined);
});

test("adiantamento: liga-se a uma só factura final do mesmo cliente", () => {
  const fa = issuedDoc("fa1", draftOf("advance_invoice", bexaltec, [{ qty: "1", price: "50000" }]));
  const draft = { ...draftOf("invoice", bexaltec, [{ qty: "1", price: "200000" }], TODAY), advanceIds: ["fa1"] };
  const ftDraft = newDocument("ft9", draft, NOW);
  assert.deepEqual(availableAdvances(draft, [fa, ftDraft], "ft9").map((d) => d.id), ["fa1"]);
  assert.deepEqual(validateAdvances(draft, [fa, ftDraft], "ft9"), {});
  assert.deepEqual(availableAdvances({ ...draft, customer: other }, [fa], null), []);

  const ft = issueByHand(ftDraft);
  const [final, faAfter] = afterIssue(ft, [fa, ftDraft], NOW);
  assert.ok(final.links.some((l) => l.relation === "uses_advance" && l.id === "fa1"));
  assert.equal(faAfter.history.at(-1)?.action, "advance_linked");
  // O total da factura final não muda: a dedução está por confirmar (P-LEG-09).
  assert.equal(final.totals?.total, "228000.00");

  // Já usado: não aparece para outra factura e é recusado.
  const another = { ...draft };
  assert.deepEqual(availableAdvances(another, [faAfter, final], "outra"), []);
  assert.match(validateAdvances(another, [faAfter, final], "outra").advances ?? "", /já está na FT 2026\/1/);
});
