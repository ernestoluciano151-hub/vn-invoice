"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/server/prisma";
import { recheckPaymentAttempt } from "@/lib/server/payments";
import { recordPlatformAudit } from "@/modules/platform-admin/audit";
import { platformActor, platformFailure, platformOk, type PlatformActionResult } from "@/modules/platform-admin/guards";

const OUTCOMES: Record<string, string> = {
  paid: "A EasyPay confirmou o pagamento. O plano foi activado pelo caminho automático.",
  already_paid: "Este pagamento já estava confirmado.",
  pending: "A EasyPay ainda não tem este pagamento como pago.",
  failed: "A EasyPay indica que o pagamento falhou.",
  expired: "A referência expirou sem pagamento.",
  discrepancy: "A resposta da EasyPay não bate certo com o pedido. Ficou para rever.",
  closed: "Este pagamento está em revisão; a reconsulta não o muda.",
  unavailable: "A ligação à EasyPay não está configurada neste servidor.",
};

/**
 * Reconsulta pedida pelo financeiro (doc. 03 §3.2). Só pergunta à EasyPay: se a API confirmar, a activação segue
 * o mesmo caminho automático do webhook. Fica auditado quem pediu e o resultado.
 */
export async function recheckPaymentAction(attemptId: string): Promise<PlatformActionResult<string>> {
  const who = await platformActor("payment.recheck");
  if (!who.ok) return who;
  const attempt = /^[0-9a-f-]{36}$/i.test(attemptId) ? await prisma.paymentAttempt.findUnique({ where: { id: attemptId }, select: { tenantId: true } }) : null;
  if (!attempt) return platformFailure("Este pagamento não existe.");
  let outcome: string;
  try {
    outcome = await recheckPaymentAttempt(attemptId);
  } catch {
    outcome = "error";
  }
  await recordPlatformAudit({ action: "payment.recheck_requested", actorId: who.value.userId, actorRole: who.value.role, targetType: "payment_attempt", targetId: attemptId, tenantId: attempt.tenantId, metadata: { outcome }, ip: who.value.ip, userAgent: who.value.userAgent });
  if (outcome === "error") return platformFailure("A EasyPay não respondeu. Tente outra vez daqui a pouco.");
  refresh();
  return platformOk(OUTCOMES[outcome] ?? "Reconsulta feita.");
}
