/**
 * Suspensão e reactivação de empresas pela equipa (doc. 03 §3.1, D-33). Puro, sem I/O.
 *
 * - Suspende-se qualquer empresa que ainda não esteja suspensa; o motivo é interno (o cliente vê só «A conta
 *   está suspensa. Fale connosco para saber mais.»).
 * - Um pagamento confirmado durante a suspensão fica registado (contrato e fim do período), mas a conta continua
 *   suspensa até a equipa decidir (activation.ts).
 * - Ao reactivar, repõe-se o estado de antes; se entretanto entrou um pagamento, fica activa. As datas fazem o
 *   resto (effectiveStatus): um trial que acabou durante a suspensão aparece logo como terminado. O trial nunca
 *   se prolonga (D-33).
 */
import { isSubscriptionStatus, type SubscriptionStatus } from "../../subscriptions/domain/status.ts";

export type RestorableStatus = Exclude<SubscriptionStatus, "suspended">;

export const SUSPENSION_MESSAGES = {
  alreadySuspended: "Esta empresa já está suspensa.",
  notSuspended: "Esta empresa não está suspensa.",
  noSubscription: "Esta empresa ainda não tem subscrição.",
} as const;

export function statusAfterSuspension(input: {
  previousStatus: string;
  previousPeriodEndsAt: Date | null;
  periodEndsAt: Date | null;
  hasContract: boolean;
}): RestorableStatus {
  const paidDuringSuspension =
    input.periodEndsAt !== null && (input.previousPeriodEndsAt === null || input.periodEndsAt.getTime() > input.previousPeriodEndsAt.getTime());
  if (paidDuringSuspension) return "active";
  if (isSubscriptionStatus(input.previousStatus) && input.previousStatus !== "suspended") return input.previousStatus;
  return input.hasContract ? "active" : "trialing";
}
