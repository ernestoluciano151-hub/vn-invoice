"use server";

import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import { prisma } from "@/lib/server/prisma";
import { emailOutbox } from "@/lib/server/email-outbox";
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { hashIdentifier, hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { documentEmail } from "@/modules/communications/email/templates";
import { EMAIL_MESSAGE_MAX } from "@/modules/company/domain/company-form";
import { isEmailConfigured } from "@/modules/communications/email/sender";
import { PdfIntegrityError, ensureOriginalPdf, hasArchivablePdf } from "@/modules/documents/pdf/archive";
import { pdfFileName } from "@/modules/documents/pdf/render";
import { isStoredDocument } from "@/modules/documents/stored";
import type { DocumentEvent } from "@/modules/documents/types";
import { auth } from "@/modules/identity/auth";
import { looksLikeEmail } from "@/modules/identity/messages";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { formatMoney } from "@/modules/invoicing/domain/money";

export type SendDocumentInput = { documentId: string; to: string; message?: string };
export type SendDocumentResult = { status: "sent" | "pending" | "failed"; to: string };

/** Envios do mesmo documento por hora: trava o uso da plataforma para spam com anexos. */
const MAX_SENDS_PER_HOUR = 5;
const MAX_MESSAGE_LENGTH = EMAIL_MESSAGE_MAX;

/**
 * Envia o PDF original de um documento emitido ao cliente, pela fila dos emails (permissão `invoice:send`).
 * O anexo é sempre o original guardado na emissão; a resposta do cliente vai para o email da empresa.
 */
export async function sendDocumentByEmail(input: SendDocumentInput): Promise<ActionResult<SendDocumentResult>> {
  const guard = await tenantAction("invoice", "send");
  if (!guard.ok) return guard;
  const { db, tenantId, userId, userName } = guard.value;

  const to = typeof input?.to === "string" ? input.to.trim() : "";
  const message = typeof input?.message === "string" ? input.message.trim() : "";
  if (!looksLikeEmail(to)) return failure("Este email não parece válido.");
  if (message.length > MAX_MESSAGE_LENGTH) return failure(`A mensagem pode ter até ${MAX_MESSAGE_LENGTH} caracteres.`);
  if (!isEmailConfigured(process.env)) return failure("O envio de emails ainda não está ligado. O documento não foi enviado.");

  const row = typeof input?.documentId === "string" ? await db.document.findFirst({ where: { id: input.documentId } }) : null;
  const doc = row && isStoredDocument(row.data) ? row.data : null;
  if (!doc) return failure("Documento não encontrado.");
  if (doc.status === "draft") return failure("Emita o documento antes de o enviar. Um rascunho não sai por email.");
  if (doc.status === "cancelled") return failure("Este documento está anulado e já não se envia.");
  if (!hasArchivablePdf(doc)) return failure("Este documento ainda não pode ser enviado por email.");

  let pdfId: string;
  try {
    pdfId = (await ensureOriginalPdf(db, tenantId, doc, userId)).pdf.id;
  } catch (error) {
    if (error instanceof PdfIntegrityError) {
      await recordAudit({ action: "document.pdf_integrity_failed", tenantId, actorId: userId, targetType: "document", targetId: doc.id });
      return failure("O PDF guardado deste documento não passou a verificação de integridade. Não foi enviado.");
    }
    throw error;
  }

  const recent = await prisma.emailOutbox.count({
    where: { tenantId, attachmentPdfId: pdfId, createdAt: { gte: new Date(Date.now() - 3600_000) } },
  });
  if (recent >= MAX_SENDS_PER_HOUR) return failure("Este documento já foi enviado várias vezes na última hora. Tente mais tarde.");

  const company = doc.company!;
  const label = getDocumentType(doc.type).label;
  const content = documentEmail({
    companyName: company.name,
    documentLabel: label,
    number: doc.number!,
    total: formatMoney(doc.totals!.total),
    message: message || undefined,
  });
  const outboxId = await emailOutbox.enqueue(
    "document",
    { to, ...content },
    { tenantId, pdfId, filename: pdfFileName(label, doc.number), replyTo: looksLikeEmail(company.email) ? company.email : undefined },
  );
  const sent = await prisma.emailOutbox.findUnique({ where: { id: outboxId }, select: { status: true } });
  const status: SendDocumentResult["status"] = sent?.status === "sent" ? "sent" : sent?.status === "failed" ? "failed" : "pending";

  await recordAudit({
    action: "document.emailed",
    tenantId,
    actorId: userId,
    targetType: "document",
    targetId: doc.id,
    // O endereço do cliente fica em hash; o envio fica ligado à linha da fila.
    metadata: { number: doc.number, recipient: hashIdentifier(to, auditHashKey()), outboxId, status },
    ip: hashIp(getIP(await headers(), auth.options), auditHashKey()),
  });
  if (status === "failed") return failure("O email não saiu. Confirme o endereço e tente de novo.");

  // Só se acrescenta ao histórico, de forma atómica: os campos fiscais do documento não mudam.
  const event: DocumentEvent = { at: new Date().toISOString(), action: "sent", actor: userName, detail: `Por email para ${to}` };
  await prisma.$executeRaw`
    update document set data = jsonb_set(data, '{history}', coalesce(data->'history', '[]'::jsonb) || ${JSON.stringify([event])}::jsonb)
    where tenant_id = ${tenantId} and id = ${doc.id}`;
  return ok({ status, to });
}
