import { randomUUID } from "node:crypto";
import { isAPIError } from "better-auth/api";
import { prisma } from "@/lib/server/prisma";
import { looksLikeEmail } from "@/modules/identity/messages";
import { platformAuditData } from "./audit";
import { platformAuth } from "./auth";
import { isPlatformRole, type PlatformRole } from "./domain/permissions";
import { checkTeamChange, cleanReason, TEAM_MESSAGES, type TeamChange } from "./domain/team";

/**
 * Equipa da plataforma (doc. 03 §3.3). Só o PLATFORM_ADMIN chega aqui (guarda `team.manage` nas acções).
 * As contas nunca se apagam: desactivam-se. Cada mudança fica na auditoria do backoffice com o motivo.
 * A regra «pelo menos um administrador activo» corre com um trinco da base, para dois pedidos ao mesmo
 * tempo não deixarem a plataforma sem administrador.
 */
export type TeamRow = {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  active: boolean;
  twoFactorEnabled: boolean;
  hasPassword: boolean;
  lastSeenAt: string | null;
  createdAt: string;
};

export type Actor = { userId: string; role: PlatformRole; ip: string | null; userAgent: string | null };
export type StoreResult = { ok: true } | { ok: false; error: string };

const TEAM_LOCK = 4_242_001;
const SET_PASSWORD_PATH = "/backoffice/definir-senha";

export async function listTeam(): Promise<TeamRow[]> {
  const rows = await prisma.platformUser.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, name: true, email: true, role: true, active: true, twoFactorEnabled: true, lastSeenAt: true, createdAt: true, _count: { select: { accounts: true } } },
  });
  return rows
    .filter((r) => isPlatformRole(r.role))
    .map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role as PlatformRole,
      active: r.active,
      twoFactorEnabled: Boolean(r.twoFactorEnabled),
      hasPassword: r._count.accounts > 0,
      lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
}

/** Envia o link de definir a senha (convite ou nova senha). Não revela nada a quem chama se falhar. */
async function sendPasswordLink(email: string): Promise<boolean> {
  try {
    await platformAuth().api.requestPasswordReset({ body: { email, redirectTo: SET_PASSWORD_PATH } });
    return true;
  } catch (error) {
    console.error(`[backoffice/equipa] não foi possível enviar o link: ${isAPIError(error) ? error.body?.code ?? error.status : error instanceof Error ? error.name : "erro"}`);
    return false;
  }
}

export async function inviteMember(actor: Actor, input: { name: unknown; email: unknown; role: unknown }): Promise<StoreResult> {
  const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (name.length < 2 || name.length > 120) return { ok: false, error: TEAM_MESSAGES.invalidName };
  if (!looksLikeEmail(email) || email.length > 254) return { ok: false, error: TEAM_MESSAGES.invalidEmail };
  if (!isPlatformRole(input.role)) return { ok: false, error: TEAM_MESSAGES.invalidRole };
  const role = input.role;

  const id = randomUUID();
  try {
    await prisma.$transaction([
      prisma.platformUser.create({ data: { id, name, email, role, invitedBy: actor.userId } }),
      prisma.platformAuditLog.create({
        data: platformAuditData({ action: "team.member_invited", actorId: actor.userId, actorRole: actor.role, targetType: "platform_user", targetId: id, metadata: { role }, ip: actor.ip, userAgent: actor.userAgent }),
      }),
    ]);
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { ok: false, error: TEAM_MESSAGES.emailTaken };
    throw error;
  }
  if (!(await sendPasswordLink(email))) {
    return { ok: false, error: "A conta foi criada, mas o email com o link não saiu. Use «Enviar link» daqui a pouco." };
  }
  return { ok: true };
}

export async function changeTeamMember(actor: Actor, input: { targetId: unknown; change: TeamChange; reason: unknown }): Promise<StoreResult> {
  if (typeof input.targetId !== "string" || !input.targetId) return { ok: false, error: "Esta conta não existe." };
  const targetId = input.targetId;
  const { change } = input;
  const needsReason = change.kind !== "send_link";
  const reason = needsReason ? cleanReason(input.reason) : null;
  if (needsReason && !reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };

  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TEAM_LOCK})`;
    const target = await tx.platformUser.findUnique({ where: { id: targetId }, select: { id: true, role: true, active: true, email: true } });
    if (!target || !isPlatformRole(target.role)) return { ok: false as const, error: "Esta conta não existe." };
    const activeAdmins = await tx.platformUser.count({ where: { role: "PLATFORM_ADMIN", active: true } });
    const problem = checkTeamChange({ actorId: actor.userId, target: { id: target.id, role: target.role, active: target.active }, change, activeAdmins });
    if (problem) return { ok: false as const, error: problem };

    const audit = (action: string, metadata?: Record<string, unknown>) =>
      tx.platformAuditLog.create({
        data: platformAuditData({ action, actorId: actor.userId, actorRole: actor.role, targetType: "platform_user", targetId, reason, metadata, ip: actor.ip, userAgent: actor.userAgent }),
      });

    switch (change.kind) {
      case "role":
        await tx.platformUser.update({ where: { id: targetId }, data: { role: change.newRole } });
        await audit("team.role_changed", { before: target.role, after: change.newRole });
        break;
      case "deactivate":
        await tx.platformUser.update({ where: { id: targetId }, data: { active: false } });
        await tx.platformSession.deleteMany({ where: { userId: targetId } });
        await tx.platformVerification.deleteMany({ where: { identifier: { startsWith: "reset-password:" }, value: targetId } });
        await audit("team.member_deactivated", { role: target.role });
        break;
      case "reactivate":
        await tx.platformUser.update({ where: { id: targetId }, data: { active: true } });
        await audit("team.member_reactivated", { role: target.role });
        break;
      case "reset_two_factor":
        await tx.platformTwoFactor.deleteMany({ where: { userId: targetId } });
        await tx.platformUser.update({ where: { id: targetId }, data: { twoFactorEnabled: false } });
        await tx.platformSession.deleteMany({ where: { userId: targetId } });
        await audit("team.two_factor_reset");
        break;
      case "send_link":
        await audit("team.password_link_sent");
        break;
    }
    return { ok: true as const, email: target.email };
  });

  if (!outcome.ok) return outcome;
  if (change.kind === "send_link" && !(await sendPasswordLink(outcome.email))) {
    return { ok: false, error: "O email com o link não saiu. Tente outra vez daqui a pouco." };
  }
  return { ok: true };
}
