"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/server/prisma";
import { KEY_FILE_MESSAGES, MAX_KEY_FILE_BYTES } from "@/modules/agt/keys/taxpayer-key-file";
import { revokeAgtKey, uploadAgtKey } from "@/modules/platform-admin/agt-keys-store";
import { platformAuditData } from "@/modules/platform-admin/audit";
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

/**
 * Chave AGT da empresa (F6): só o administrador, com motivo, só para empresas do ensaio em homologação. O ficheiro e a
 * senha vivem só neste pedido: a chave grava-se cifrada e a senha não se guarda. Nada disto vai para logs.
 */
export async function uploadAgtKeyAction(tenantId: string, form: FormData): Promise<Result> {
  const who = await platformActor("agt.keys.manage");
  if (!who.ok) return who;
  const actor = who.value;
  const file = form.get("file");
  const passphrase = form.get("passphrase");
  if (!(file instanceof File) || file.size === 0) return platformFailure(KEY_FILE_MESSAGES.empty);
  if (file.size > MAX_KEY_FILE_BYTES) return platformFailure(KEY_FILE_MESSAGES.tooBig);
  try {
    const result = await uploadAgtKey(
      prisma,
      { tenantId, file: Buffer.from(await file.arrayBuffer()), passphrase: typeof passphrase === "string" ? passphrase : undefined, reason: form.get("reason"), actorId: actor.userId, env: process.env },
      (entry) => platformAuditData({ ...entry, actorId: actor.userId, actorRole: actor.role, targetType: "company", targetId: tenantId, tenantId, ip: actor.ip, userAgent: actor.userAgent }),
    );
    if (!result.ok) return platformFailure(result.error);
    refresh();
    return platformOk(result.replaced ? "Chave substituída. A anterior foi apagada do servidor." : "Chave guardada, cifrada no servidor.");
  } catch (error) {
    console.error(`[backoffice/agt-key] falhou o carregamento: ${error instanceof Error ? error.name : "erro"}`);
    return platformFailure("Não foi possível guardar a chave. Tente de novo.");
  }
}

export async function revokeAgtKeyAction(tenantId: string, reason: string): Promise<Result> {
  const who = await platformActor("agt.keys.manage");
  if (!who.ok) return who;
  const actor = who.value;
  try {
    const result = await revokeAgtKey(prisma, { tenantId, reason, actorId: actor.userId }, (entry) =>
      platformAuditData({ ...entry, actorId: actor.userId, actorRole: actor.role, targetType: "company", targetId: tenantId, tenantId, ip: actor.ip, userAgent: actor.userAgent }),
    );
    if (!result.ok) return platformFailure(result.error);
    refresh();
    return platformOk("Chave retirada e apagada do servidor. A empresa deixa de poder assinar até carregar outra.");
  } catch (error) {
    console.error(`[backoffice/agt-key] falhou a retirada: ${error instanceof Error ? error.name : "erro"}`);
    return platformFailure("Não foi possível retirar a chave. Tente de novo.");
  }
}
