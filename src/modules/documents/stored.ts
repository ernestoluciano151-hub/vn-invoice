/**
 * Documento tal como fica guardado (neste navegador até à Fase 3; depois na base
 * de dados com o mesmo formato).
 *
 * Regras (docs/invoicing.md, P-LEG-02, FIS-DOC-01):
 * - rascunho: sem número, editável; pode ser apagado com motivo (fica registo);
 * - documento numerado: nunca é apagado nem editado. A pró-forma (sem valor
 *   fiscal) anula-se com motivo; uma factura emitida só se anula com nota de crédito.
 */
import type { DocumentTypeCode } from "../invoicing/config/document-types.ts";
import type { InvoiceDraft } from "../invoicing/domain/draft.ts";
import type { DocumentTotals } from "../invoicing/domain/calculate.ts";
import type { BankAccount } from "../company/types.ts";
import type { PaymentMechanismCode } from "../invoicing/config/payment-mechanisms.ts";
import type { DocumentEvent } from "./types.ts";

export type StoredDocumentStatus = "draft" | "issued" | "cancelled";

/** Resposta do cliente a uma pró-forma emitida. */
export type ProformaResponse = "pending" | "accepted" | "refused";

/** Dados da empresa congelados na emissão: alterar as configurações não muda documentos emitidos. */
export type CompanySnapshot = {
  name: string;
  taxId: string;
  address: string;
  municipality: string;
  province: string;
  country: string;
  phone: string;
  email: string;
  website?: string;
  logoDataUrl?: string;
  bankAccounts: BankAccount[];
  footer?: string;
};

export type DocumentLink = {
  id: string;
  type: DocumentTypeCode;
  number: string | null;
  relation:
    | "converted_from"
    | "converted_to"
    | "cloned_from"
    /** Nota de crédito ou de débito → documento de origem, e o inverso. */
    | "adjusts"
    | "adjusted_by"
    /** Recibo → documento pago, e o inverso. */
    | "settles"
    | "settled_by"
    /** F7: correcção → documento rejeitado pela AGT, e o inverso. */
    | "corrects"
    | "corrected_by"
    /** Factura final → factura de adiantamento, e o inverso. */
    | "uses_advance"
    | "advance_used_by";
};

/** Parte de um recibo imputada a um documento em aberto. */
export type ReceiptAllocation = { documentId: string; number: string; amount: string };

/** Conteúdo próprio do recibo (o recibo não tem linhas de artigo). */
export type ReceiptPayment = {
  mechanism: PaymentMechanismCode;
  allocations: ReceiptAllocation[];
};

export type StoredDocument = {
  id: string;
  type: DocumentTypeCode;
  status: StoredDocumentStatus;
  /** Ex.: "PP 2026/3". null enquanto rascunho. */
  number: string | null;
  /** Ex.: "PP 2026". */
  series: string | null;
  sequence: number | null;
  /** Conteúdo (cliente e linhas já são cópias). Deixa de mudar na emissão. */
  draft: InvoiceDraft;
  /** Totais congelados na emissão. */
  totals: DocumentTotals | null;
  company: CompanySnapshot | null;
  response?: ProformaResponse;
  /** Só no recibo. */
  payment?: ReceiptPayment;
  cancellation?: { at: string; reason: string };
  links: DocumentLink[];
  history: DocumentEvent[];
  createdAt: string;
  updatedAt: string;
  issuedAt?: string;
};

/** Registo de um rascunho apagado: o conteúdo sai, o motivo fica. */
export type DeletedDraftRecord = {
  id: string;
  documentId: string;
  type: DocumentTypeCode;
  customerName: string;
  reason: string;
  at: string;
  actor: string;
};

export function isStoredDocument(v: unknown): v is StoredDocument {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Partial<StoredDocument>;
  return (
    typeof d.id === "string" &&
    typeof d.type === "string" &&
    (d.status === "draft" || d.status === "issued" || d.status === "cancelled") &&
    typeof d.draft === "object" &&
    d.draft !== null &&
    Array.isArray(d.draft.lines) &&
    Array.isArray(d.history) &&
    Array.isArray(d.links)
  );
}

export function isDeletedDraftRecord(v: unknown): v is DeletedDraftRecord {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Partial<DeletedDraftRecord>;
  return typeof r.id === "string" && typeof r.documentId === "string" && typeof r.reason === "string" && typeof r.at === "string";
}
