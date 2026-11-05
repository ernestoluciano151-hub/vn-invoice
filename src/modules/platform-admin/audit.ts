/**
 * Auditoria do backoffice (doc. 03 §4): tabela `platform_audit_log`, só de acrescentar (gatilho na base).
 * Guarda quem, com que papel, a acção, o alvo, o motivo e o antes/depois sem segredos. O IP vai em hash.
 */
import { prisma } from "@/lib/server/prisma";
import { hashIp, sanitizeMetadata } from "@/modules/audit/domain/audit-entry";
import { auditHashKey } from "@/modules/audit/recorder";

export type PlatformAuditEntry = {
  action: string;
  actorId?: string | null;
  actorRole?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  tenantId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  /** IP em claro: grava-se só o hash. */
  ip?: string | null;
  userAgent?: string | null;
};

/** Grava um evento. Uma falha fica no log do servidor (sem os dados do evento) e não interrompe a operação. */
export async function recordPlatformAudit(entry: PlatformAuditEntry): Promise<void> {
  try {
    await prisma.platformAuditLog.create({ data: platformAuditData(entry) });
  } catch (error) {
    console.error(`[backoffice/audit] falhou o registo «${entry.action}»: ${error instanceof Error ? error.name : "erro"}`);
  }
}

/** Para as acções em que o registo tem de ficar na mesma transacção que a alteração. */
export function platformAuditData(entry: PlatformAuditEntry) {
  return {
    action: entry.action,
    actorId: entry.actorId ?? null,
    actorRole: entry.actorRole ?? null,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    tenantId: entry.tenantId ?? null,
    reason: entry.reason ?? null,
    metadata: entry.metadata ? (sanitizeMetadata(entry.metadata) as object) : undefined,
    ip: hashIp(entry.ip, auditHashKey()),
    userAgent: entry.userAgent?.slice(0, 300) ?? null,
  };
}
