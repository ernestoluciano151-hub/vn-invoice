/**
 * Recibos (puro, sem I/O).
 *
 * DP 71/25: há recibo em cada pagamento, total ou parcial, excepto com
 * factura-recibo. Um recibo pode pagar vários documentos do mesmo cliente e
 * pagar só parte de cada um [ARQ]; nunca mais do que está em aberto (regra
 * também observada no FactPlus).
 * O recibo não recalcula impostos (docs/fiscal-engine/document-lifecycle.md).
 * Os impostos retidos, repercutidos e cativos a mostrar no recibo, e o Selo
 * (P-LEG-08), ficam por confirmar.
 */
import { Money, ZERO, formatMoney } from "../../invoicing/domain/money.ts";
import { isValidIsoDate, formatDateIso } from "../../invoicing/config/commercial-terms.ts";
import { isPaymentMechanism } from "../../invoicing/config/payment-mechanisms.ts";
import type { DocumentTotals } from "../../invoicing/domain/calculate.ts";
import type { Customer } from "../../customers/types.ts";
import { LOCAL_ACTOR, newDocument, validateReason, type Result } from "./lifecycle.ts";
import { SETTLEABLE_TYPES, isIssued, sameCustomer, settlement } from "./settlement.ts";
import type { ReceiptPayment, StoredDocument } from "../stored.ts";

export type ReceiptInput = {
  customer: Customer;
  issueDate: string;
  payment: ReceiptPayment;
  notes: string;
};

export function receiptTotal(payment: ReceiptPayment | undefined): string {
  return (payment?.allocations ?? []).reduce((s, a) => s.plus(a.amount), ZERO).toFixed(2);
}

/** Totais no formato dos outros documentos: o recibo não tem linhas nem imposto próprio. */
export function receiptTotals(payment: ReceiptPayment | undefined): DocumentTotals {
  const total = receiptTotal(payment);
  return { lines: [], subtotal: total, discountTotal: "0.00", netTotal: total, taxTotal: "0.00", total, taxes: [] };
}

function receiptDraft(input: ReceiptInput) {
  return {
    documentType: "receipt" as const,
    seriesId: "auto",
    customer: input.customer,
    issueDate: input.issueDate,
    paymentTermId: "immediate" as const,
    dueDate: input.issueDate,
    paymentMethodId: "other" as const,
    currency: "AOA" as const,
    notes: input.notes,
    lines: [],
  };
}

export function newReceipt(id: string, input: ReceiptInput, now: string): StoredDocument {
  return { ...newDocument(id, receiptDraft(input), now), payment: input.payment };
}

export function updateReceipt(doc: StoredDocument, input: ReceiptInput, now: string): Result<StoredDocument> {
  if (doc.type !== "receipt" || doc.status !== "draft") return { ok: false, reasons: ["Este recibo já foi emitido e não pode ser alterado."] };
  return {
    ok: true,
    value: {
      ...doc,
      draft: receiptDraft(input),
      payment: input.payment,
      updatedAt: now,
      history: [...doc.history, { at: now, action: "updated", actor: LOCAL_ACTOR }],
    },
  };
}

export type ReceiptErrors = { form: string[]; allocations: Record<string, string> };

export function hasReceiptErrors(e: ReceiptErrors): boolean {
  return e.form.length > 0 || Object.keys(e.allocations).length > 0;
}

/** Verifica o recibo contra o que está em aberto em cada documento. */
export function validateReceipt(doc: StoredDocument, all: readonly StoredDocument[], today: string): ReceiptErrors {
  const errors: ReceiptErrors = { form: [], allocations: {} };
  const customer = doc.draft.customer;
  const date = doc.draft.issueDate;
  if (!customer) errors.form.push("Escolha o cliente.");
  if (!isValidIsoDate(date)) errors.form.push("Data do pagamento inválida.");
  else if (date > today) errors.form.push("A data do pagamento não pode ser posterior a hoje.");
  if (!doc.payment || !isPaymentMechanism(doc.payment.mechanism)) errors.form.push("Escolha o meio de pagamento.");

  const allocations = (doc.payment?.allocations ?? []).filter((a) => !new Money(a.amount || "0").isZero());
  if (!allocations.length) errors.form.push("Indique o valor pago em pelo menos um documento.");

  for (const a of allocations) {
    const target = all.find((d) => d.id === a.documentId);
    if (!target || !isIssued(target) || !SETTLEABLE_TYPES.includes(target.type)) {
      errors.allocations[a.documentId] = `${a.number} já não está em aberto.`;
      continue;
    }
    if (!sameCustomer(target.draft.customer, customer)) {
      errors.allocations[a.documentId] = "É de outro cliente.";
      continue;
    }
    const amount = new Money(a.amount);
    const open = new Money(settlement(target, all).open);
    if (amount.isNegative()) errors.allocations[a.documentId] = "O valor não pode ser negativo.";
    else if (amount.decimalPlaces() > 2) errors.allocations[a.documentId] = "No máximo 2 casas decimais.";
    else if (amount.gt(open)) errors.allocations[a.documentId] = `Está em aberto ${formatMoney(open)}.`;
    else if (isValidIsoDate(date) && date < target.draft.issueDate) {
      errors.allocations[a.documentId] = `O pagamento não pode ser anterior a ${formatDateIso(target.draft.issueDate)}.`;
    }
  }
  return errors;
}

/** Anular um recibo emitido: fica guardado com o motivo e os documentos voltam a ficar em aberto. */
export function cancelReceipt(
  receipt: StoredDocument,
  reason: string,
  now: string,
  all: readonly StoredDocument[],
): Result<{ receipt: StoredDocument; settled: StoredDocument[] }> {
  if (receipt.type !== "receipt" || receipt.status !== "issued") return { ok: false, reasons: ["Só um recibo emitido pode ser anulado."] };
  const invalid = validateReason(reason);
  if (invalid) return { ok: false, reasons: [invalid] };
  const text = reason.trim();
  const settled = (receipt.payment?.allocations ?? [])
    .map((a) => ({ a, doc: all.find((d) => d.id === a.documentId) }))
    .filter((x): x is { a: (typeof x)["a"]; doc: StoredDocument } => x.doc !== undefined)
    .map(({ a, doc }) => ({
      ...doc,
      updatedAt: now,
      history: [
        ...doc.history,
        { at: now, action: "payment_cancelled" as const, actor: LOCAL_ACTOR, detail: `${receipt.number} anulado (${formatMoney(a.amount)}): ${text}` },
      ],
    }));
  return {
    ok: true,
    value: {
      receipt: {
        ...receipt,
        status: "cancelled",
        cancellation: { at: now, reason: text },
        updatedAt: now,
        history: [...receipt.history, { at: now, action: "cancelled", actor: LOCAL_ACTOR, detail: text }],
      },
      settled,
    },
  };
}
