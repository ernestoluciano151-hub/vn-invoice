import { createHash } from "node:crypto";
import { prisma } from "@/lib/server/prisma";
import { sanitizeMetadata, type AuditEntry } from "./domain/audit-entry";

/** Chave própria para os hashes, derivada do segredo do Better Auth (nunca o segredo em si). */
export function auditHashKey(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET em falta.");
  return createHash("sha256").update(`vn-invoice/audit/v1:${secret}`).digest("hex");
}

/**
 * Grava um evento. Uma falha não interrompe a operação do utilizador, mas fica no log do servidor
 * (sem os dados do evento) para ser investigada.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action: entry.action,
        tenantId: entry.tenantId ?? null,
        actorId: entry.actorId ?? null,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        metadata: entry.metadata ? (sanitizeMetadata(entry.metadata) as object) : undefined,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent?.slice(0, 300) ?? null,
      },
    });
  } catch (error) {
    console.error(`[audit] falhou o registo «${entry.action}»: ${error instanceof Error ? error.name : "erro"}`);
  }
}
