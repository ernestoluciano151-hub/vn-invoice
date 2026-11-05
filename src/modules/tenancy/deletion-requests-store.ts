/**
 * Pedidos de eliminação da conta da empresa (tabela `account_deletion_requests`). Só servidor. A base garante
 * um pedido em aberto de cada vez e que um pedido feito não muda, só se cancela.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { databaseErrorCode } from "../../lib/server/database-error.ts";

export type OpenDeletionRequest = { id: string; createdAt: string; requestedByName: string | null };

export async function openDeletionRequest(db: PrismaClient, tenantId: string): Promise<OpenDeletionRequest | null> {
  const row = await db.accountDeletionRequest.findFirst({
    where: { tenantId, status: "pending" },
    select: { id: true, createdAt: true, requestedBy: true },
  });
  if (!row) return null;
  const user = await db.user.findUnique({ where: { id: row.requestedBy }, select: { name: true } });
  return { id: row.id, createdAt: row.createdAt.toISOString(), requestedByName: user?.name ?? null };
}

/** Regista o pedido. Devolve nulo se já houver um em aberto (o índice único decide nas corridas). */
export async function createDeletionRequest(db: PrismaClient, tenantId: string, userId: string, reason: string | null): Promise<string | null> {
  try {
    const row = await db.accountDeletionRequest.create({ data: { tenantId, requestedBy: userId, reason }, select: { id: true } });
    return row.id;
  } catch (error) {
    if (databaseErrorCode(error) === "23505") return null;
    throw error;
  }
}

/** Cancela o pedido em aberto. Devolve o id cancelado, ou nulo se não havia nenhum. */
export async function cancelDeletionRequest(db: PrismaClient, tenantId: string, userId: string): Promise<string | null> {
  const open = await db.accountDeletionRequest.findFirst({ where: { tenantId, status: "pending" }, select: { id: true } });
  if (!open) return null;
  const done = await db.accountDeletionRequest.updateMany({
    where: { id: open.id, tenantId, status: "pending" },
    data: { status: "cancelled", closedAt: new Date(), closedBy: userId },
  });
  return done.count === 1 ? open.id : null;
}
