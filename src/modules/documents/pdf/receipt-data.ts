/**
 * Dados do PDF do recibo (puro). Cada documento pago aparece com o total e o IVA que ficaram nele na
 * emissão; o recibo não recalcula nada. Um documento que já não se encontre fica com «·».
 */
import { paymentMechanismLabel } from "../../invoicing/config/payment-mechanisms.ts";
import { receiptTotal } from "../domain/receipts.ts";
import type { CompanySnapshot, StoredDocument } from "../stored.ts";
import type { ReceiptPdfData } from "./template.ts";

export function paidDocumentIds(receipt: StoredDocument): string[] {
  return [...new Set((receipt.payment?.allocations ?? []).map((a) => a.documentId))];
}

export function receiptPdfData(
  receipt: StoredDocument,
  paid: readonly StoredDocument[],
  company: CompanySnapshot,
  state: ReceiptPdfData["state"],
): ReceiptPdfData {
  const byId = new Map(paid.map((d) => [d.id, d]));
  return {
    number: receipt.number,
    state,
    company,
    customer: receipt.draft.customer ?? null,
    issueDate: receipt.draft.issueDate,
    mechanism: receipt.payment ? paymentMechanismLabel(receipt.payment.mechanism) : "",
    rows: (receipt.payment?.allocations ?? []).map((a) => {
      const doc = byId.get(a.documentId);
      return {
        number: a.number,
        issueDate: doc?.draft.issueDate ?? null,
        total: doc?.totals?.total ?? null,
        taxTotal: doc?.totals?.taxTotal ?? null,
        amount: a.amount,
      };
    }),
    total: receiptTotal(receipt.payment),
    notes: receipt.draft.notes,
    issuedAt: receipt.issuedAt ?? undefined,
  };
}
