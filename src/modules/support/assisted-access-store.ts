import type { PrismaClient } from "../../generated/prisma/client.ts";
import { ASSISTED_MESSAGES, ASSISTED_VIEW_ACTIONS, grantExpiry, isGrantActive } from "./domain/assisted-access.ts";

/**
 * Autorizações de acesso assistido (D-07). Recebe a base explícita para os testes de integração. A empresa vem
 * sempre da sessão (tenantAction) ou, no backoffice, do URL da ficha depois da guarda da permissão.
 */
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export type GrantView = { id: string; grantedAt: string; expiresAt: string; revokedAt: string | null; grantedBy: string; revokedBy: string | null; active: boolean };

const LOCK_BASE = 4_242_100;

export async function activeGrant(db: PrismaClient, tenantId: string, now = new Date()) {
  const row = await db.supportAccessGrant.findFirst({
    where: { tenantId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { grantedAt: "desc" },
  });
  return row && isGrantActive(row, now) ? row : null;
}

/** Abre uma autorização de 1 hora. Uma de cada vez por empresa (trinco por empresa na transacção). */
export async function grantAssistedAccess(db: PrismaClient, input: { tenantId: string; userId: string }, now = new Date()): Promise<Result<{ id: string; expiresAt: Date }>> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_BASE}, hashtext(${input.tenantId}))`;
    const open = await tx.supportAccessGrant.findFirst({ where: { tenantId: input.tenantId, revokedAt: null, expiresAt: { gt: now } }, select: { id: true } });
    if (open) return { ok: false as const, error: ASSISTED_MESSAGES.alreadyActive };
    const row = await tx.supportAccessGrant.create({
      data: { tenantId: input.tenantId, grantedBy: input.userId, grantedAt: now, expiresAt: grantExpiry(now) },
      select: { id: true, expiresAt: true },
    });
    return { ok: true as const, value: row };
  });
}

/** Termina mais cedo a autorização activa da empresa. */
export async function revokeAssistedAccess(db: PrismaClient, input: { tenantId: string; userId: string }, now = new Date()): Promise<Result<{ id: string }>> {
  const open = await activeGrant(db, input.tenantId, now);
  if (!open) return { ok: false, error: ASSISTED_MESSAGES.notActive };
  const { count } = await db.supportAccessGrant.updateMany({
    where: { id: open.id, tenantId: input.tenantId, revokedAt: null },
    data: { revokedAt: now, revokedBy: input.userId },
  });
  return count ? { ok: true, value: { id: open.id } } : { ok: false, error: ASSISTED_MESSAGES.notActive };
}

/** O que a empresa vê: as últimas autorizações e o que a equipa abriu, com o nome de quem abriu. */
export async function assistedAccessHistory(db: PrismaClient, tenantId: string, now = new Date()) {
  const [grants, views] = await Promise.all([
    db.supportAccessGrant.findMany({ where: { tenantId }, orderBy: { grantedAt: "desc" }, take: 10 }),
    db.platformAuditLog.findMany({
      where: { tenantId, action: { in: [...ASSISTED_VIEW_ACTIONS] } },
      orderBy: { occurredAt: "desc" },
      take: 50,
      select: { id: true, occurredAt: true, action: true, actorId: true, targetId: true, metadata: true },
    }),
  ]);
  const userIds = [...new Set([...grants.flatMap((g) => [g.grantedBy, g.revokedBy]), ...views.map((v) => v.actorId)].filter((x): x is string => Boolean(x)))];
  const [clients, staff] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
    db.platformUser.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
  ]);
  const clientName = new Map(clients.map((u) => [u.id, u.name]));
  const staffName = new Map(staff.map((u) => [u.id, u.name]));
  return {
    grants: grants.map(
      (g): GrantView => ({
        id: g.id,
        grantedAt: g.grantedAt.toISOString(),
        expiresAt: g.expiresAt.toISOString(),
        revokedAt: g.revokedAt?.toISOString() ?? null,
        grantedBy: clientName.get(g.grantedBy) ?? "Utilizador removido",
        revokedBy: g.revokedBy ? (clientName.get(g.revokedBy) ?? "Utilizador removido") : null,
        active: isGrantActive(g, now),
      }),
    ),
    views: views.map((v) => {
      const meta = (v.metadata ?? {}) as { number?: unknown };
      return {
        id: v.id,
        at: v.occurredAt.toISOString(),
        who: (v.actorId && staffName.get(v.actorId)) || "Equipa VN INVOICE",
        what: v.action === "company.assisted_documents_viewed" ? "Abriu a lista de documentos" : `Abriu o documento ${typeof meta.number === "string" ? meta.number : "sem número (rascunho)"}`,
      };
    }),
  };
}
