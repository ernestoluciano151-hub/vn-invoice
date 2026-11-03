import { Resend } from "resend";
import type { EmailContent } from "./templates.ts";

/**
 * Envio de emails transaccionais (Resend, doc. 05 §1). Sem chave ou remetente, o envio falha
 * com erro claro: nunca finge que enviou.
 */
export type EmailAttachment = { filename: string; content: Buffer; contentType: string };
export type EmailMessage = EmailContent & { to: string; idempotencyKey?: string; replyTo?: string; attachments?: EmailAttachment[] };

export interface EmailSender {
  send(message: EmailMessage): Promise<{ id: string }>;
}

export class EmailNotConfiguredError extends Error {
  override name = "EmailNotConfiguredError";
}

export class EmailSendError extends Error {
  override name = "EmailSendError";
  /** Recusa que não muda com novas tentativas (ex.: endereço inválido). */
  readonly permanent: boolean;
  constructor(message: string, permanent = false) {
    super(message);
    this.permanent = permanent;
  }
}

/** Erros do Resend que repetir não resolve. */
const PERMANENT_RESEND_ERRORS = new Set(["validation_error", "invalid_from_address", "invalid_to_address"]);

type Env = Record<string, string | undefined>;

export type EmailConfig = { apiKey: string; from: string } | { missing: string[] };

export function loadEmailConfig(env: Env): EmailConfig {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  const missing = [!apiKey && "RESEND_API_KEY", !from && "EMAIL_FROM"].filter((v): v is string => Boolean(v));
  return apiKey && from ? { apiKey, from } : { missing };
}

/** Para a UI mostrar o estado real: sem configuração, não diz que enviou. */
export function isEmailConfigured(env: Env): boolean {
  return !("missing" in loadEmailConfig(env));
}

export function createEmailSender(config: EmailConfig): EmailSender {
  if ("missing" in config) {
    return {
      async send() {
        throw new EmailNotConfiguredError(`Email não configurado: falta ${config.missing.join(", ")}.`);
      },
    };
  }
  const resend = new Resend(config.apiKey);
  return {
    async send({ to, subject, html, text, idempotencyKey, replyTo, attachments }) {
      const { data, error } = await resend.emails.send(
        { from: config.from, to, subject, html, text, ...(replyTo ? { replyTo } : {}), ...(attachments?.length ? { attachments } : {}) },
        idempotencyKey ? { idempotencyKey } : undefined,
      );
      if (error || !data) {
        throw new EmailSendError(`O Resend recusou o envio: ${error?.name ?? "sem resposta"}.`, PERMANENT_RESEND_ERRORS.has(error?.name ?? ""));
      }
      return { id: data.id };
    },
  };
}
