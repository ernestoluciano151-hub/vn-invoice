/**
 * Saldo dos documentos de venda (puro, sem I/O).
 *
 * Em aberto = total − notas de crédito emitidas − recibos emitidos.
 * A nota de débito é um documento a receber por si, com o seu próprio saldo.
 * Só documentos emitidos contam: rascunhos e anulados não mexem no saldo.
 */
import { Money, ZERO } from "../../invoicing/domain/money.ts";
import type { DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import type { Customer } from "../../customers/types.ts";
import type { StoredDocument } from "../stored.ts";

/** Ficam a aguardar pagamento e liquidam-se com recibo. */
export const SETTLEABLE_TYPES: readonly DocumentTypeCode[] = ["invoice", "global_invoice", "advance_invoice", "debit_note"];

/** Aceitam nota de crédito e nota de débito. */
export const ADJUSTABLE_TYPES: readonly DocumentTypeCode[] = ["invoice", "invoice_receipt", "global_invoice", "advance_invoice"];

export type SettlementStatus = "unpaid" | "partially_paid" | "paid" | "credited";

export type Settlement = {
  total: string;
  credited: string;
  paid: string;
  open: string;
  status: SettlementStatus;
};

export const isIssued = (d: StoredDocument) => d.status === "issued";

/** Mesmo cliente: mesmo registo, ou o mesmo NIF quando ambos o têm. */
export function sameCustomer(a: Customer | null | undefined, b: Customer | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  const ta = a.taxId.trim().toUpperCase();
  return ta !== "" && ta === b.taxId.trim().toUpperCase();
}

/** Notas de crédito ou de débito emitidas sobre o documento. */
export function issuedAdjustments(originId: string, all: readonly StoredDocument[], type: "credit_note" | "debit_note"): StoredDocument[] {
  return all.filter((d) => d.type === type && isIssued(d) && d.draft.origin?.documentId === originId);
}

/** Recibos emitidos (não anulados) com uma parte imputada ao documento. */
export function issuedReceiptsFor(documentId: string, all: readonly StoredDocument[]): StoredDocument[] {
  return all.filter((d) => d.type === "receipt" && isIssued(d) && d.payment?.allocations.some((a) => a.documentId === documentId));
}

function paidTo(documentId: string, all: readonly StoredDocument[]): Money {
  return issuedReceiptsFor(documentId, all).reduce(
    (sum, r) => r.payment!.allocations.filter((a) => a.documentId === documentId).reduce((s, a) => s.plus(a.amount), sum),
    ZERO,
  );
}

export function settlement(doc: StoredDocument, all: readonly StoredDocument[]): Settlement {
  const total = new Money(doc.totals?.total ?? "0");
  const credited = issuedAdjustments(doc.id, all, "credit_note").reduce((s, nc) => s.plus(nc.totals?.total ?? "0"), ZERO);
  // A factura-recibo fica paga no acto da emissão.
  const paid = doc.type === "invoice_receipt" ? total : paidTo(doc.id, all);
  const rawOpen = total.minus(credited).minus(paid);
  const open = rawOpen.isNegative() ? ZERO : rawOpen;

  let status: SettlementStatus;
  if (open.gt(0)) status = paid.gt(0) ? "partially_paid" : "unpaid";
  else status = paid.isZero() && credited.gt(0) ? "credited" : "paid";

  return { total: total.toFixed(2), credited: credited.toFixed(2), paid: paid.toFixed(2), open: open.toFixed(2), status };
}

export type SettlementView = { label: string; tone: "success" | "warning" | "danger" | "neutral" | "info" };

/** Rótulo do estado de pagamento de um documento emitido que se liquida com recibo; null nos outros. */
export function settlementView(doc: StoredDocument, all: readonly StoredDocument[], today: string): SettlementView | null {
  if (!isIssued(doc) || !SETTLEABLE_TYPES.includes(doc.type)) return null;
  const s = settlement(doc, all);
  if (s.status === "paid") return { label: "Paga", tone: "success" };
  if (s.status === "credited") return { label: "Creditada", tone: "neutral" };
  if (doc.draft.dueDate < today) return { label: "Vencida", tone: "danger" };
  return s.status === "partially_paid" ? { label: "Paga em parte", tone: "warning" } : { label: "Por pagar", tone: "info" };
}

/** Documentos emitidos do cliente com valor em aberto, do mais antigo para o mais recente. */
export function openDocumentsFor(customer: Customer, all: readonly StoredDocument[]): { doc: StoredDocument; settlement: Settlement }[] {
  return all
    .filter((d) => isIssued(d) && SETTLEABLE_TYPES.includes(d.type) && sameCustomer(d.draft.customer, customer))
    .map((doc) => ({ doc, settlement: settlement(doc, all) }))
    .filter((r) => new Money(r.settlement.open).gt(0))
    .sort((a, b) => a.doc.draft.issueDate.localeCompare(b.doc.draft.issueDate) || (a.doc.sequence ?? 0) - (b.doc.sequence ?? 0));
}
