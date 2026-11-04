import type { PrismaClient } from "../../generated/prisma/client.ts";
import { loadEntitlements } from "../subscriptions/store.ts";
import type { SeatUsage } from "./domain/seats.ts";

/**
 * Limite de utilizadores da empresa: o do trial ou o do contrato em vigor (doc. 04 §4). Só servidor.
 */
export async function seatLimit(db: PrismaClient, tenantId: string): Promise<number> {
  return (await loadEntitlements(db, tenantId)).limits.users;
}

/** Membros e convites pendentes dentro do prazo, contados na base de dados. */
export async function seatUsage(db: PrismaClient, tenantId: string, now = new Date()): Promise<SeatUsage> {
  const [members, pendingInvitations, limit] = await Promise.all([
    db.member.count({ where: { organizationId: tenantId } }),
    db.invitation.count({ where: { organizationId: tenantId, status: "pending", expiresAt: { gt: now } } }),
    seatLimit(db, tenantId),
  ]);
  return { members, pendingInvitations, limit };
}
