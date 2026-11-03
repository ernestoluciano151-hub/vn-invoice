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
  "auth.two_factor_enabled",
  "auth.two_factor_disabled",
  "auth.backup_codes_regenerated",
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
  "document.pdf_integrity_failed",
  "document.emailed",
  "report.exported",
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
