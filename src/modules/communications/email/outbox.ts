/**
 * Fila dos emails transaccionais na base de dados (doc. 05 §1). Infraestrutura: recebe o cliente Prisma e o
 * remetente, para os testes usarem a base de testes e um remetente falso. Várias instâncias podem processar
 * a fila ao mesmo tempo: cada linha é reservada com `FOR UPDATE SKIP LOCKED`, e a chave de idempotência do
 * Resend (o id da linha) evita um email duplicado se o processo cair a meio.
 */
import { createHash } from "node:crypto";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { EmailSendError, type EmailMessage, type EmailSender } from "./sender.ts";
import { EMAIL_VALIDITY_MS, STUCK_AFTER_MS, afterFailure, type EmailKind } from "./outbox-policy.ts";

type Claimed = {
  id: string;
  kind: string;
  to_address: string;
  subject: string | null;
  html: string | null;
  text: string | null;
  attempts: number;
  expires_at: Date;
  reply_to: string | null;
  tenant_id: string | null;
  attachment_pdf_id: string | null;
  attachment_name: string | null;
};

/** Envio de um documento: a empresa e o PDF original que vai anexado (lido no momento do envio). */
export type OutboxAttachment = { tenantId: string; pdfId: string; filename: string; replyTo?: string };

/** O PDF guardado já não bate com o SHA-256: não sai. */
class AttachmentIntegrityError extends EmailSendError {
  constructor() {
    super("O PDF anexado não passou a verificação de integridade.", true);
  }
}

const CLEARED = { subject: null, html: null, text: null };

/** Motivo curto para guardar: o tipo do erro, nunca a mensagem completa (pode ter o endereço). */
function reason(error: unknown): string {
  if (error instanceof EmailSendError) return error.message.slice(0, 120);
  return error instanceof Error ? error.name : "erro desconhecido";
}

export function createEmailOutbox(db: PrismaClient, sender: EmailSender, now: () => Date = () => new Date()) {
  async function deliver(row: Claimed) {
    if (!row.subject || !row.html || !row.text) {
      await db.emailOutbox.update({ where: { id: row.id }, data: { status: "failed", lastError: "sem conteúdo", ...CLEARED } });
      return "failed" as const;
    }
    const message: EmailMessage = { to: row.to_address, subject: row.subject, html: row.html, text: row.text, idempotencyKey: row.id };
    if (row.reply_to) message.replyTo = row.reply_to;
    try {
      if (row.attachment_pdf_id && row.tenant_id && row.attachment_name) {
        message.attachments = [await loadAttachment(row.tenant_id, row.attachment_pdf_id, row.attachment_name)];
      }
      const { id } = await sender.send(message);
      await db.emailOutbox.update({
        where: { id: row.id },
        data: { status: "sent", sentAt: now(), providerId: id, lastError: null, ...CLEARED },
      });
      return "sent" as const;
    } catch (error) {
      const permanent = error instanceof EmailSendError && error.permanent;
      const outcome = afterFailure(row.attempts, now(), row.expires_at, permanent);
      await db.emailOutbox.update({
        where: { id: row.id },
        data:
          outcome.status === "pending"
            ? { status: "pending", nextAttemptAt: outcome.nextAttemptAt, lastError: reason(error) }
            : { status: "failed", lastError: reason(error), ...CLEARED },
      });
      console.error(`[email] tentativa ${row.attempts} de «${row.kind}» falhou: ${reason(error)}`);
      return outcome.status;
    }
  }

  async function loadAttachment(tenantId: string, pdfId: string, filename: string) {
    const pdf = await db.documentPdf.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: pdfId } } });
    const content = Buffer.from(pdf.content);
    if (createHash("sha256").update(content).digest("hex") !== pdf.sha256) throw new AttachmentIntegrityError();
    return { filename, content, contentType: pdf.mimeType };
  }

  /** Reserva até `limit` linhas prontas a sair (ou presas a meio de um envio antigo). */
  async function claim(limit: number, id?: string): Promise<Claimed[]> {
    const at = now();
    const stuckBefore = new Date(at.getTime() - STUCK_AFTER_MS);
    return db.$queryRaw<Claimed[]>`
      update email_outbox set status = 'sending', attempts = attempts + 1, next_attempt_at = ${at}
      where id in (
        select id from email_outbox
        where (${id ?? null}::uuid is null or id = ${id ?? null}::uuid)
          and expires_at > ${at}
          and ((status = 'pending' and next_attempt_at <= ${at}) or (status = 'sending' and next_attempt_at <= ${stuckBefore}))
        order by next_attempt_at
        limit ${limit}
        for update skip locked
      )
      returning id, kind, to_address, subject, html, text, attempts, expires_at, reply_to, tenant_id, attachment_pdf_id, attachment_name`;
  }

  return {
    /** Regista o email e tenta já o primeiro envio. Devolve o id da linha. */
    async enqueue(kind: EmailKind, message: EmailMessage, attachment?: OutboxAttachment): Promise<string> {
      const created = await db.emailOutbox.create({
        data: {
          kind,
          toAddress: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(attachment
            ? { tenantId: attachment.tenantId, attachmentPdfId: attachment.pdfId, attachmentName: attachment.filename, replyTo: attachment.replyTo ?? null }
            : {}),
          expiresAt: new Date(now().getTime() + EMAIL_VALIDITY_MS[kind]),
        },
        select: { id: true },
      });
      const [row] = await claim(1, created.id);
      if (row) await deliver(row);
      return created.id;
    },

    /** Novas tentativas: envia o que está pronto e fecha o que já expirou. */
    async processDue(limit = 20): Promise<{ sent: number; retried: number; failed: number; expired: number }> {
      const expired = await db.emailOutbox.updateMany({
        where: { status: { in: ["pending", "sending"] }, expiresAt: { lte: now() } },
        data: { status: "failed", lastError: "expirou antes de sair", ...CLEARED },
      });
      const result = { sent: 0, retried: 0, failed: 0, expired: expired.count };
      for (const row of await claim(limit)) {
        const status = await deliver(row);
        if (status === "sent") result.sent += 1;
        else if (status === "pending") result.retried += 1;
        else result.failed += 1;
      }
      return result;
    },
  };
}

export type EmailOutbox = ReturnType<typeof createEmailOutbox>;
