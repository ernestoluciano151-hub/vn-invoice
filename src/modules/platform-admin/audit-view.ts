import { prisma } from "@/lib/server/prisma";
import { auditActionLabel } from "./domain/labels";

/**
 * Auditoria do backoffice (doc. 03 §3.5): só leitura e só o PLATFORM_ADMIN (audit.read). O IP está guardado
 * como hash e não aparece; os metadados já foram limpos na escrita.
 */
export const AUDIT_GROUPS = ["all", "platform", "team", "company", "payment", "promo", "note", "agt"] as const;
export type AuditGroup = (typeof AUDIT_GROUPS)[number];
export const isAuditGroup = (value: unknown): value is AuditGroup => typeof value === "string" && (AUDIT_GROUPS as readonly string[]).includes(value);

const PAGE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listPlatformAudit(group: AuditGroup, before?: string) {
  const cursor = before && UUID.test(before) ? before : undefined;
  const rows = await prisma.platformAuditLog.findMany({
    where: group === "all" ? {} : { action: { startsWith: `${group}.` } },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: PAGE + 1,
    select: { id: true, occurredAt: true, actorId: true, actorRole: true, action: true, targetType: true, targetId: true, tenantId: true, reason: true },
  });
  const page = rows.slice(0, PAGE);
  const actorIds = [...new Set(page.map((r) => r.actorId).filter((v): v is string => Boolean(v)))];
  const tenantIds = [...new Set(page.map((r) => r.tenantId).filter((v): v is string => Boolean(v)))];
  const [actors, tenants] = await Promise.all([
    prisma.platformUser.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }),
    prisma.organization.findMany({ where: { id: { in: tenantIds } }, select: { id: true, name: true } }),
  ]);
  const actorName = new Map(actors.map((a) => [a.id, a.name]));
  const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
  return {
    rows: page.map((r) => ({
      id: r.id,
      at: r.occurredAt.toISOString(),
      actor: r.actorId ? actorName.get(r.actorId) ?? "Conta da equipa" : "Sistema",
      actorRole: r.actorRole,
      action: r.action,
      actionLabel: auditActionLabel(r.action),
      target: r.targetType ? `${r.targetType}${r.targetId ? ` ${r.targetId.slice(0, 8)}` : ""}` : null,
      tenantId: r.tenantId,
      tenantName: r.tenantId ? tenantName.get(r.tenantId) ?? null : null,
      reason: r.reason,
    })),
    next: rows.length > PAGE ? page[page.length - 1].id : null,
  };
}
