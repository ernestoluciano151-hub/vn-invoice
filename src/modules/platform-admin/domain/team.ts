/**
 * Regras da gestão da equipa (doc. 03 §3.3). Puro, sem I/O. Só o PLATFORM_ADMIN gere a equipa; ninguém
 * mexe na própria conta por aqui e a plataforma nunca fica sem um administrador activo.
 */
import { isPlatformRole, type PlatformRole } from "./permissions.ts";

export type TeamTarget = { id: string; role: PlatformRole; active: boolean };
export type TeamChange =
  | { kind: "role"; newRole: PlatformRole }
  | { kind: "deactivate" }
  | { kind: "reactivate" }
  | { kind: "reset_two_factor" }
  | { kind: "send_link" };

export const TEAM_MESSAGES = {
  self: "Não pode fazer isto à sua própria conta. Peça a outro administrador.",
  lastAdmin: "A plataforma tem de ficar com pelo menos um administrador activo.",
  sameRole: "Esta pessoa já tem esse papel.",
  inactive: "Esta conta está desactivada. Reactive-a primeiro.",
  alreadyActive: "Esta conta já está activa.",
  alreadyInactive: "Esta conta já está desactivada.",
  reasonRequired: "Escreva o motivo. Fica no registo de auditoria.",
  invalidRole: "Escolha um dos papéis da lista.",
  invalidName: "Escreva o nome da pessoa.",
  invalidEmail: "Este email não parece válido.",
  emailTaken: "Já existe uma conta da equipa com este email.",
} as const;

export const REASON_MIN = 5;
export const REASON_MAX = 500;

/** Motivo obrigatório nas acções sensíveis (doc. 03 §4). Devolve o texto limpo, ou `null` se não serve. */
export function cleanReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reason = value.replace(/\s+/g, " ").trim();
  return reason.length >= REASON_MIN && reason.length <= REASON_MAX ? reason : null;
}

export function checkTeamChange(input: { actorId: string; target: TeamTarget; change: TeamChange; activeAdmins: number }): string | null {
  const { actorId, target, change, activeAdmins } = input;
  if (target.id === actorId) return TEAM_MESSAGES.self;
  const removesAdmin = target.active && target.role === "PLATFORM_ADMIN";
  switch (change.kind) {
    case "role":
      if (!isPlatformRole(change.newRole)) return TEAM_MESSAGES.invalidRole;
      if (!target.active) return TEAM_MESSAGES.inactive;
      if (change.newRole === target.role) return TEAM_MESSAGES.sameRole;
      if (removesAdmin && activeAdmins <= 1) return TEAM_MESSAGES.lastAdmin;
      return null;
    case "deactivate":
      if (!target.active) return TEAM_MESSAGES.alreadyInactive;
      if (removesAdmin && activeAdmins <= 1) return TEAM_MESSAGES.lastAdmin;
      return null;
    case "reactivate":
      return target.active ? TEAM_MESSAGES.alreadyActive : null;
    case "reset_two_factor":
    case "send_link":
      return target.active ? null : TEAM_MESSAGES.inactive;
  }
}
