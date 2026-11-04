"use server";

import { refresh } from "next/cache";
import { isPlatformRole } from "@/modules/platform-admin/domain/permissions";
import type { TeamChange } from "@/modules/platform-admin/domain/team";
import { platformActor, platformFailure, platformOk, type PlatformActionResult } from "@/modules/platform-admin/guards";
import { changeTeamMember, inviteMember } from "@/modules/platform-admin/team-store";

/** Equipa da plataforma (doc. 03 §3.3): só o PLATFORM_ADMIN (`team.manage`). Tudo fica na auditoria. */
const actor = () => platformActor("team.manage");

export async function inviteTeamMember(input: { name: string; email: string; role: string }): Promise<PlatformActionResult> {
  const who = await actor();
  if (!who.ok) return who;
  const result = await inviteMember(who.value, input);
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk(undefined);
}

export async function updateTeamMember(input: {
  targetId: string;
  kind: TeamChange["kind"];
  newRole?: string;
  reason?: string;
}): Promise<PlatformActionResult> {
  const who = await actor();
  if (!who.ok) return who;
  let change: TeamChange;
  switch (input.kind) {
    case "role":
      if (!isPlatformRole(input.newRole)) return platformFailure("Escolha um dos papéis da lista.");
      change = { kind: "role", newRole: input.newRole };
      break;
    case "deactivate":
    case "reactivate":
    case "reset_two_factor":
    case "send_link":
      change = { kind: input.kind };
      break;
    default:
      return platformFailure("Acção desconhecida.");
  }
  const result = await changeTeamMember(who.value, { targetId: input.targetId, change, reason: input.reason });
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk(undefined);
}
