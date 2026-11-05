"use server";

import { refresh } from "next/cache";
import { addPlatformNote, reactivateCompany, revokeCompanySessions, suspendCompany } from "@/modules/platform-admin/companies-store";
import { platformActor, platformFailure, platformOk, type PlatformActionResult } from "@/modules/platform-admin/guards";

/**
 * Acções sobre uma empresa (doc. 03 §3.1). Todas com motivo e auditoria. Não há prolongamento do trial nem
 * confirmação de pagamentos (D-33, D-06).
 */
type Result = PlatformActionResult<string | undefined>;

export async function suspendCompanyAction(tenantId: string, reason: string): Promise<Result> {
  const who = await platformActor("company.suspend");
  if (!who.ok) return who;
  const result = await suspendCompany(who.value, tenantId, reason);
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk("A empresa ficou suspensa. As pessoas da empresa vêem só a mensagem de conta suspensa.");
}

export async function reactivateCompanyAction(tenantId: string, reason: string): Promise<Result> {
  const who = await platformActor("company.suspend");
  if (!who.ok) return who;
  const result = await reactivateCompany(who.value, tenantId, reason);
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk("A empresa foi reactivada.");
}

export async function revokeCompanySessionsAction(tenantId: string, reason: string): Promise<Result> {
  const who = await platformActor("company.revoke_sessions");
  if (!who.ok) return who;
  const result = await revokeCompanySessions(who.value, tenantId, reason);
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk(`Sessões terminadas: ${result.count ?? 0}.`);
}

export async function addCompanyNoteAction(tenantId: string, body: string): Promise<Result> {
  const who = await platformActor("company.notes");
  if (!who.ok) return who;
  const result = await addPlatformNote(who.value, { targetType: "company", targetId: tenantId, body });
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk(undefined);
}
