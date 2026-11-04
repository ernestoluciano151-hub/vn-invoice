"use server";

/**
 * Utilizadores e perfis da empresa activa (Configurações). Cada acção passa pela guarda `tenantAction`
 * (sessão, empresa da sessão, papel e permissão da matriz) e depois pelo Better Auth, que volta a verificar
 * a permissão, protege o proprietário, envia o convite e regista a auditoria. O limite de utilizadores está
 * no gancho do convite (auth.ts), por isso vale também para quem chama a API directamente.
 */
import { headers } from "next/headers";
import { isAPIError } from "better-auth/api";
import { prisma } from "@/lib/server/prisma";
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { INVITABLE_ROLES, isInvitableRole, isTenantRole, type TenantRole } from "@/modules/authorization/domain/permissions";
import { auth } from "@/modules/identity/auth";
import { authErrorMessage, looksLikeEmail } from "@/modules/identity/messages";
import { seatsUsed } from "@/modules/tenancy/domain/seats";
import { seatUsage } from "@/modules/tenancy/seats";

export type TeamMember = { id: string; name: string; email: string; role: TenantRole; joinedAt: string; isYou: boolean };
export type TeamInvitation = { id: string; email: string; role: TenantRole; expiresAt: string };
export type TeamView = {
  members: TeamMember[];
  invitations: TeamInvitation[];
  seats: { used: number; limit: number };
  can: { invite: boolean; changeRole: boolean; remove: boolean };
};

const ROLE_ORDER: Record<TenantRole, number> = { owner: 0, admin: 1, operator: 2, accountant: 3 };
const INVITABLE = new Set<string>(INVITABLE_ROLES);

function authFailure(error: unknown): ActionResult<never> {
  if (!isAPIError(error)) throw error;
  const code = typeof error.body?.code === "string" ? error.body.code : null;
  return failure(authErrorMessage({ code, status: error.statusCode }));
}

export async function loadTeam(): Promise<ActionResult<TeamView>> {
  const guard = await tenantAction("user", "view");
  if (!guard.ok) return guard;
  const { tenantId, userId, can } = guard.value;
  const now = new Date();
  const [members, invitations, usage] = await Promise.all([
    prisma.member.findMany({
      where: { organizationId: tenantId },
      select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.invitation.findMany({
      where: { organizationId: tenantId, status: "pending", expiresAt: { gt: now } },
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true, role: true, expiresAt: true },
    }),
    seatUsage(prisma, tenantId, now),
  ]);
  return ok({
    members: members
      .filter((m) => isTenantRole(m.role))
      .map((m) => ({
        id: m.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role as TenantRole,
        joinedAt: m.createdAt.toISOString(),
        isYou: m.user.id === userId,
      }))
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt.localeCompare(b.joinedAt)),
    invitations: invitations
      .filter((i) => isTenantRole(i.role))
      .map((i) => ({ id: i.id, email: i.email, role: i.role as TenantRole, expiresAt: i.expiresAt.toISOString() })),
    seats: { used: seatsUsed(usage), limit: usage.limit },
    can: { invite: can("user", "invite"), changeRole: can("user", "update_role"), remove: can("user", "disable") },
  });
}

export async function inviteTeamMember(input: { email: string; role: string }): Promise<ActionResult> {
  const guard = await tenantAction("user", "invite");
  if (!guard.ok) return guard;
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!looksLikeEmail(email)) return failure("Este email não parece válido.");
  if (!isInvitableRole(input?.role)) return failure(authErrorMessage({ code: "ROLE_NOT_INVITABLE" }));
  try {
    await auth.api.createInvitation({
      body: { email, role: input.role, organizationId: guard.value.tenantId },
      headers: await headers(),
    });
    return ok(undefined);
  } catch (error) {
    return authFailure(error);
  }
}

/** Reenvia o email e renova o prazo de um convite pendente desta empresa. */
export async function resendTeamInvitation(invitationId: string): Promise<ActionResult> {
  const guard = await tenantAction("user", "invite");
  if (!guard.ok) return guard;
  const invitation = await prisma.invitation.findFirst({
    where: { id: String(invitationId), organizationId: guard.value.tenantId, status: "pending" },
    select: { email: true, role: true },
  });
  if (!invitation || !invitation.role || !INVITABLE.has(invitation.role)) return failure(authErrorMessage({ code: "INVITATION_NOT_FOUND" }));
  try {
    await auth.api.createInvitation({
      body: { email: invitation.email, role: invitation.role as (typeof INVITABLE_ROLES)[number], organizationId: guard.value.tenantId, resend: true },
      headers: await headers(),
    });
    return ok(undefined);
  } catch (error) {
    return authFailure(error);
  }
}

export async function cancelTeamInvitation(invitationId: string): Promise<ActionResult> {
  const guard = await tenantAction("user", "invite");
  if (!guard.ok) return guard;
  const invitation = await prisma.invitation.findFirst({
    where: { id: String(invitationId), organizationId: guard.value.tenantId },
    select: { id: true },
  });
  if (!invitation) return failure(authErrorMessage({ code: "INVITATION_NOT_FOUND" }));
  try {
    await auth.api.cancelInvitation({ body: { invitationId: invitation.id }, headers: await headers() });
    return ok(undefined);
  } catch (error) {
    return authFailure(error);
  }
}

export async function changeTeamMemberRole(input: { memberId: string; role: string }): Promise<ActionResult> {
  const guard = await tenantAction("user", "update_role");
  if (!guard.ok) return guard;
  if (!isInvitableRole(input?.role)) return failure(authErrorMessage({ code: "ROLE_NOT_ASSIGNABLE" }));
  try {
    await auth.api.updateMemberRole({
      body: { memberId: String(input.memberId), role: input.role, organizationId: guard.value.tenantId },
      headers: await headers(),
    });
    return ok(undefined);
  } catch (error) {
    return authFailure(error);
  }
}

export async function removeTeamMember(memberId: string): Promise<ActionResult> {
  const guard = await tenantAction("user", "disable");
  if (!guard.ok) return guard;
  const member = await prisma.member.findFirst({
    where: { id: String(memberId), organizationId: guard.value.tenantId },
    select: { id: true, userId: true },
  });
  if (!member) return failure(authErrorMessage({ code: "MEMBER_NOT_FOUND" }));
  // Sair da empresa por conta própria é outra operação; aqui só se retiram outras pessoas.
  if (member.userId === guard.value.userId) return failure("Não pode retirar-se a si próprio da equipa.");
  try {
    await auth.api.removeMember({
      body: { memberIdOrEmail: member.id, organizationId: guard.value.tenantId },
      headers: await headers(),
    });
    return ok(undefined);
  } catch (error) {
    return authFailure(error);
  }
}
