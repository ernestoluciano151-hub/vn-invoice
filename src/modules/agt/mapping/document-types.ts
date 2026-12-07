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
  // AGT-FE-v2 ("Listar Facturas"): RC é o "Recibo de Caixa", tratado como factura/recibo e só usado
  // por contribuintes no Regime de Caixa do IVA; RG é o "Recibo Geral". O código do recibo de cada
  // pagamento fica por confirmar com o contabilista (AGT-DOC-05); o envio com paymentReceipt
  // também ainda não está suportado (P-AGT-12).
  receipt: null,
  // FIS-DOC-01: proforma não consta da lista oficial.
  proforma: null,
};

export function toAgtDocumentType(t: InternalDocumentType): AgtDocumentType | null {
  return MAP[t];
}

/**
 * [DOC] lines não é preenchido em AR e RG (aí usa-se paymentReceipt). Na v1 o RC também constava;
 * a v2 retira-o destas listas e trata-o como factura/recibo, com linhas.
 */
export function usesPaymentReceipt(t: AgtDocumentType): boolean {
  return t === "AR" || t === "RG";
}

/**
 * Tipos com linhas que a conversão para o registarFactura trata nesta versão (F4). Os outros tipos fiscais
 * (recibo, autofacturação) continuam com a emissão bloqueada.
 */
const CONVERTIBLE: ReadonlySet<AgtDocumentType> = new Set(["FT", "FR", "FA", "FG", "NC", "ND"]);

export function isAgtConvertibleType(t: InternalDocumentType): boolean {
  const agt = MAP[t];
  return agt !== null && CONVERTIBLE.has(agt);
}
