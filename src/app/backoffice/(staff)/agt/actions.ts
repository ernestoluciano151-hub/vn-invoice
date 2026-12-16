"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/server/prisma";
import { releaseAbandonedSubmission } from "@/modules/platform-admin/agt-release-store";
import { platformAuditData } from "@/modules/platform-admin/audit";
import { platformActor, platformFailure, platformOk, type PlatformActionResult } from "@/modules/platform-admin/guards";

/**
 * «Voltar a enviar» um pedido abandonado antes de chegar à AGT (Revisão AGT, 15/12/2026). Só o administrador, com
 * motivo; a regra e a prova (E93 recente) são verificadas no servidor e na base, não aqui.
 */
export async function releaseAbandonedSubmissionAction(tenantId: string, submissionUuid: string, reason: string): Promise<PlatformActionResult<string | undefined>> {
  const who = await platformActor("agt.submission.release");
  if (!who.ok) return who;
  const actor = who.value;
  try {
    const result = await releaseAbandonedSubmission(prisma, { tenantId, submissionUuid, reason, actorId: actor.userId }, (entry) =>
      platformAuditData({ ...entry, actorId: actor.userId, actorRole: actor.role, targetType: "agt_submission", targetId: submissionUuid, tenantId, ip: actor.ip, userAgent: actor.userAgent }),
    );
    if (!result.ok) return platformFailure(result.error);
    refresh();
    return platformOk(
      result.documents === 1
        ? "O documento volta a sair num pedido novo, na próxima volta da tarefa."
        : `Os ${result.documents} documentos voltam a sair num pedido novo, na próxima volta da tarefa.`,
    );
  } catch (error) {
    console.error(`[backoffice/agt-release] falhou: ${error instanceof Error ? error.name : "erro"}`);
    return platformFailure("Não foi possível voltar a enviar. Tente de novo.");
  }
}
