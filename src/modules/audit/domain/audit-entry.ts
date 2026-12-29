import { createHmac } from "node:crypto";

/**
 * Registo de auditoria (docs/security.md §3, docs/consolidacao/01 §4). Só de acrescentar:
 * a base de dados recusa UPDATE e DELETE na tabela audit_log.
 */
export const AUDIT_ACTIONS = [
  "auth.sign_up",
  "auth.email_verified",
  "auth.sign_in",
  "auth.sign_in_failed",
  "auth.sign_in_two_factor_required",
  "auth.two_factor_failed",
  "auth.sign_out",
  "auth.password_reset",
  /** Alerta ao dono da conta: alguém tentou registar-se com o seu email ou NIF (D-26). */
  "auth.existing_account_alert",
  "auth.two_factor_enabled",
  "auth.two_factor_disabled",
  "auth.backup_codes_regenerated",
  /** A equipa da plataforma terminou as sessões das pessoas da empresa (backoffice, D-33). */
  "auth.sessions_revoked",
  "tenant.created",
  "tenant.updated",
  "tenant.switched",
  "member.invited",
  "member.invitation_cancelled",
  "member.invitation_rejected",
  "member.joined",
  "member.role_changed",
  "member.removed",
  "document.pdf_archived",
  "document.pdf_downloaded",
  "document.json_downloaded",
  "document.pdf_integrity_failed",
  "document.emailed",
  "report.exported",
  "subscription.created",
  "subscription.status_changed",
  "subscription.trial_ended_tax_id",
  "subscription.notice_sent",
  "subscription.order_created",
  "subscription.order_cancelled",
  "account.deletion_requested",
  "account.deletion_cancelled",
  "subscription.order_expired",
  /** Pagamentos EasyPay (Fase 5). Nenhum vem de uma acção manual de «marcar como pago» (D-06). */
  "payment.attempt_created",
  "payment.reference_created",
  "payment.confirmed",
  "payment.failed",
  "payment.expired",
  "payment.discrepancy",
  "subscription.activated",
  "support.access_granted",
  "support.access_revoked",
  /** A equipa da plataforma guardou, substituiu ou retirou a chave AGT de testes da empresa (F6). Sem o motivo interno. */
  "agt.taxpayer_key_stored",
  "agt.taxpayer_key_replaced",
  "agt.taxpayer_key_revoked",
  /** A equipa da plataforma mandou outra vez os documentos de um pedido abandonado antes de chegar à AGT. */
  "agt.submission_released",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  action: AuditAction;
  tenantId?: string | null;
  actorId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
  /** IP já em hash (hashIp); nunca em claro. */
  ip?: string | null;
  userAgent?: string | null;
};

const SECRET_KEY = /pass(word)?|senha|token|secret|code|key|otp|cookie|authorization/i;
const MAX_STRING = 200;

/** Tira dos metadados tudo o que possa ser segredo e corta textos longos. */
export function sanitizeMetadata(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[profundidade]";
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitizeMetadata(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? "[removido]" : sanitizeMetadata(inner, depth + 1);
  }
  return out;
}

/** IP em hash com chave (HMAC-SHA256): permite agrupar tentativas sem guardar o endereço. */
export function hashIp(ip: string | null | undefined, key: string): string | null {
  if (!ip) return null;
  return createHmac("sha256", key).update(ip).digest("hex").slice(0, 32);
}

/** Email de quem falhou o login, em hash pela mesma razão. */
export function hashIdentifier(value: string, key: string): string {
  return createHmac("sha256", key).update(value.trim().toLowerCase()).digest("hex").slice(0, 32);
}
