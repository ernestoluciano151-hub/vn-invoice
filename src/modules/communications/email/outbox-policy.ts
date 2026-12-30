/**
 * Regras da fila de emails (doc. 05 §1, «email_outbox»). Puro, sem I/O.
 * Cada email tem um prazo: depois de o link expirar, não vale a pena insistir.
 */
export const EMAIL_KINDS = ["verification", "password_reset", "password_changed", "invitation", "document", "subscription", "security", "operations"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export const MAX_ATTEMPTS = 5;
/** Espera antes da tentativa seguinte (depois da 1.ª, 2.ª, …). */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
/** Uma linha «a enviar» há mais do que isto ficou presa (o processo caiu a meio). */
export const STUCK_AFTER_MS = 5 * 60_000;

const HOUR = 60 * 60_000;
/** Até quando o email ainda serve: os links de verificação e de nova senha valem 1 hora; o convite e o envio de um documento, 7 dias. */
export const EMAIL_VALIDITY_MS: Record<EmailKind, number> = {
  verification: HOUR,
  password_reset: HOUR,
  password_changed: 24 * HOUR,
  invitation: 7 * 24 * HOUR,
  document: 7 * 24 * HOUR,
  /** Um aviso de prazo deixa de servir passado um dia. */
  subscription: 24 * HOUR,
  /** Alerta de segurança ao dono da conta (tentativa de registo com o seu email ou NIF). */
  security: 24 * HOUR,
  /** Aviso à equipa de uma avaria num serviço externo. */
  operations: 24 * HOUR,
};

export type AttemptOutcome =
  | { status: "sent" }
  | { status: "pending"; nextAttemptAt: Date }
  | { status: "failed" };

/** Depois de uma tentativa falhada: tentar de novo mais tarde, ou desistir. */
export function afterFailure(attempts: number, now: Date, expiresAt: Date, permanent: boolean): AttemptOutcome {
  if (permanent || attempts >= MAX_ATTEMPTS) return { status: "failed" };
  const delay = RETRY_DELAYS_MS[Math.min(attempts, RETRY_DELAYS_MS.length) - 1] ?? RETRY_DELAYS_MS[0];
  const nextAttemptAt = new Date(now.getTime() + delay);
  return nextAttemptAt >= expiresAt ? { status: "failed" } : { status: "pending", nextAttemptAt };
}
