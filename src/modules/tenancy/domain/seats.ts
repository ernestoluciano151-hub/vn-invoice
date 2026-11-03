/**
 * Lugares de utilizador de uma empresa (docs/consolidacao/04 §4, «Utilizadores»). Puro, sem I/O.
 * Contam todos os membros, incluindo o proprietário, e os convites ainda por aceitar e dentro do prazo.
 */
export type SeatUsage = { members: number; pendingInvitations: number; limit: number };

export const SEAT_LIMIT_REACHED = "USER_LIMIT_REACHED";

export function seatsUsed(usage: SeatUsage): number {
  return usage.members + usage.pendingInvitations;
}

export function seatsLeft(usage: SeatUsage): number {
  return Math.max(0, usage.limit - seatsUsed(usage));
}

/** Um convite novo ocupa um lugar: só se aceita com pelo menos um livre. */
export function canInviteAnother(usage: SeatUsage): boolean {
  return seatsLeft(usage) > 0;
}

/** Um convite conta enquanto está pendente e não expirou (o mesmo critério do Better Auth). */
export function isPendingInvitation(invitation: { status: string; expiresAt: Date }, now: Date): boolean {
  return invitation.status === "pending" && invitation.expiresAt.getTime() > now.getTime();
}
