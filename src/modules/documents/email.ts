/**
 * Dados do email de um documento emitido (modelo em communications/email/transactional.ts), tirados do
 * documento guardado: empresa e totais congelados na emissão, nada recalculado. Os valores saem no formato
 * único («300.000,00 Kz») e as datas em DD/MM/AAAA.
 */
import { renderTransactionalEmail, type TransactionalEmailData } from "../communications/email/transactional.ts";
import type { EmailContent } from "../communications/email/templates.ts";
import { EMAIL_LOGO_PATH } from "../communications/email/layout.ts";
import { BANK_ACCOUNT_KINDS } from "../company/types.ts";
import { getDocumentType } from "../invoicing/config/document-types.ts";
import { formatDateIso } from "../invoicing/config/commercial-terms.ts";
import { formatMoney } from "../invoicing/domain/money.ts";
import type { StoredDocument } from "./stored.ts";

/** Logótipo do VN INVOICE servido pelo site público (os clientes de email não abrem data URLs). */
export { EMAIL_LOGO_PATH };

export function documentEmailData(doc: StoredDocument, options: { message?: string; siteUrl: string }): TransactionalEmailData {
  if (!doc.company || !doc.number || !doc.totals) throw new Error("Só documentos emitidos seguem por email.");
  const type = getDocumentType(doc.type);
  const isReceipt = doc.type === "receipt";
  const showsDue = !isReceipt && doc.type !== "credit_note";
  return {
    kind: isReceipt ? "receipt" : "invoice",
    issuer: {
      name: doc.company.name,
      taxId: doc.company.taxId,
      bankAccounts: doc.company.bankAccounts.map((b) => ({
        label: (b.kind === "other" ? b.label : BANK_ACCOUNT_KINDS.find((k) => k.id === b.kind)?.label) || "Conta",
        value: b.value,
      })),
    },
    customerName: doc.draft.customer?.name || undefined,
    document: {
      label: type.label,
      number: doc.number,
      issueDate: formatDateIso(doc.draft.issueDate),
      dueDate: showsDue ? formatDateIso(doc.draft.dueDate) : undefined,
      dueLabel: showsDue ? (type.hasValidity ? "Válido até" : "Vencimento") : undefined,
      total: formatMoney(doc.totals.total),
    },
    message: options.message,
    logoUrl: `${options.siteUrl}${EMAIL_LOGO_PATH}`,
  };
}

export function documentEmailContent(doc: StoredDocument, options: { message?: string; siteUrl: string }): EmailContent {
  return renderTransactionalEmail(documentEmailData(doc, options));
}
