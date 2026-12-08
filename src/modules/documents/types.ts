/**
 * Modelo de leitura de um documento (listagem, detalhe, painel).
 * Até à Fase 3 é alimentado por `src/lib/demo/documents.ts` (dados de
 * demonstração); depois, por consultas Prisma com o mesmo formato.
 */
import type { DocumentTypeCode } from "../invoicing/config/document-types.ts";
import type { AgtDocumentState } from "../agt/submission/state-machine.ts";

/** Estado comercial interno (não confundir com o estado AGT). */
export type DocumentStatus = "draft" | "issued" | "cancelled";

export type PaymentStatus = "unpaid" | "partially_paid" | "paid" | "not_applicable";

export type DocumentEvent = {
  at: string; // ISO 8601
  action:
    | "created"
    | "updated"
    | "issued"
    | "sent"
    | "payment_registered"
    | "cancelled"
    | "archived"
    | "comment"
    | "converted"
    | "accepted"
    | "refused"
    | "cloned"
    | "credited"
    /** F7: no documento rejeitado, quando nasce e quando é emitida a correcção. */
    | "corrected"
    | "debited"
    | "payment_cancelled"
    | "advance_linked";
  actor: string;
  detail?: string;
};

/** Evento de integração AGT tal como registado (mensagens oficiais intactas). */
export type AgtEventView = {
  at: string;
  state: AgtDocumentState;
  requestId?: string;
  errors?: { code: string; description: string }[];
};

export type DocumentLineView = {
  code: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountPercent: string;
  taxLabel: string;
  base: string;
  tax: string;
};

export type DocumentView = {
  id: string;
  type: DocumentTypeCode;
  /** null enquanto rascunho. */
  number: string | null;
  seriesCode: string;
  status: DocumentStatus;
  paymentStatus: PaymentStatus;
  agtState: AgtDocumentState;
  archived: boolean;
  customer: { id: string; name: string; taxId: string };
  issueDate: string; // AAAA-MM-DD
  dueDate: string; // vencimento ou validade (pró-forma)
  reference?: string; // V/ Ref. do cliente
  currency: "AOA";
  lines: DocumentLineView[];
  subtotal: string;
  discountTotal: string;
  netTotal: string;
  taxTotal: string;
  total: string;
  amountPaid: string;
  notes?: string;
  /** Documentos ligados (ex.: pró-forma → factura, factura → nota de crédito). */
  related: { id: string; type: DocumentTypeCode; number: string | null }[];
  history: DocumentEvent[];
  agtEvents: AgtEventView[];
  isDemo: boolean;
};
