import type { PrismaClient } from "../../generated/prisma/client.ts";
import { trialLimits } from "../plans/config/trial.ts";
import type { SeatUsage } from "./domain/seats.ts";

/**
 * Limite de utilizadores das empresas. Sem assinaturas (Fase 4), todas estão em trial; depois passa a ser
 * o do contrato em vigor de cada empresa. Só servidor.
 */
export function seatLimit(): number {
  return trialLimits().users;
}

/** Membros e convites pendentes dentro do prazo, contados na base de dados. */
export async function seatUsage(db: PrismaClient, tenantId: string, now = new Date()): Promise<SeatUsage> {
  const [members, pendingInvitations] = await Promise.all([
    db.member.count({ where: { organizationId: tenantId } }),
    db.invitation.count({ where: { organizationId: tenantId, status: "pending", expiresAt: { gt: now } } }),
  ]);
  return { members, pendingInvitations, limit: seatLimit() };
}
