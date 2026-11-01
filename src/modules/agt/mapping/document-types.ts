/**
 * Mapeamento tipo interno → código AGT [DOC — lista de documentType].
 * Tipos internos sem correspondência oficial (proforma) não são comunicados.
 */
export const AGT_DOCUMENT_TYPES = [
  "FA", "FT", "FR", "FG", "GF", "AC", "AR", "TV", "RC", "RG", "RE", "ND", "NC", "AF", "RP", "RA", "CS", "LD",
] as const;
export type AgtDocumentType = (typeof AGT_DOCUMENT_TYPES)[number];

export type InternalDocumentType =
  | "invoice"
  | "invoice_receipt"
  | "proforma"
  | "credit_note"
  | "debit_note"
  | "receipt"
  | "advance_invoice"
  | "global_invoice"
  | "self_billing"
  | "transport_guide"
  | "order";

const MAP: Record<InternalDocumentType, AgtDocumentType | null> = {
  invoice: "FT",
  invoice_receipt: "FR",
  credit_note: "NC",
  debit_note: "ND",
  advance_invoice: "FA",
  global_invoice: "FG",
  self_billing: "AF",
  // Não constam da lista oficial de documentType.
  transport_guide: null,
  order: null,
  // RC é "Recibo em numerário (cash)" numa página e "Recibo Emitido" noutra; RG "Recibo Geral"/"Outros Recibos".
  // A escolha depende do meio de pagamento e está pendente de confirmação.
  receipt: null,
  // FIS-DOC-01: proforma não consta da lista oficial.
  proforma: null,
};

export function toAgtDocumentType(t: InternalDocumentType): AgtDocumentType | null {
  return MAP[t];
}

/** [DOC] lines não é preenchido em AR, RC, RG (aí usa-se paymentReceipt). */
export function usesPaymentReceipt(t: AgtDocumentType): boolean {
  return t === "AR" || t === "RC" || t === "RG";
}
