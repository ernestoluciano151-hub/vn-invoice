import type { PrismaClient } from "../../generated/prisma/client.ts";
import { paymentErrorSummary } from "./domain/error-summary.ts";
import type { PaymentProvider } from "./domain/provider.ts";
import { luandaDay, RECONCILE_WINDOW_DAYS, reconcileCharge, shouldRunToday } from "./domain/reconcile.ts";

/**
 * Conciliação diária com a EasyPay (doc. 03 §3.2, doc. 05 §9 regra 5).
 *
 * Para cada cobrança nossa dos últimos 30 dias, pergunta à API (`GET /charges/{id}`) e compara. Só regista:
 * não muda pagamentos, não activa planos (D-06). O que a EasyPay tem e nós não (uma cobrança criada fora da
 * app) fica de fora, porque a documentação não descreve como listar as cobranças por data (pergunta E-11).
 *
 * Uma volta por dia (índice único parcial na base): duas réplicas ao mesmo tempo não fazem duas voltas. Uma volta
 * que falha não ocupa o dia: a hora seguinte tenta outra vez, até `MAX_FAILED_PER_DAY` falhas.
 */
export type ReconcileOutcome =
  | { outcome: "skipped" }
  | { outcome: "done"; runId: string; checked: number; differences: number; notChecked: number }
  | { outcome: "failed"; runId: string };

const DAY_MS = 86_400_000;
export const MAX_FAILED_PER_DAY = 3;

export async function runDailyReconciliation(
  db: PrismaClient,
  provider: Pick<PaymentProvider, "name" | "getCharge">,
  options: { now?: () => Date; force?: boolean } = {},
): Promise<ReconcileOutcome> {
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  const day = luandaDay(startedAt);
  if (!options.force) {
    const last = await db.paymentReconciliationRun.findFirst({ where: { status: { not: "failed" } }, orderBy: { day: "desc" }, select: { day: true } });
    if (!shouldRunToday(startedAt, last?.day ?? null)) return { outcome: "skipped" };
    const failedToday = await db.paymentReconciliationRun.count({ where: { day, status: "failed" } });
    if (failedToday >= MAX_FAILED_PER_DAY) return { outcome: "skipped" };
  }

  const windowStart = new Date(startedAt.getTime() - RECONCILE_WINDOW_DAYS * DAY_MS);
  let runId: string;
  try {
    ({ id: runId } = await db.paymentReconciliationRun.create({ data: { day, provider: provider.name, windowStart }, select: { id: true } }));
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { outcome: "skipped" }; // outra réplica já começou
    throw error;
  }

  try {
    const attempts = await db.paymentAttempt.findMany({
      where: { providerChargeId: { not: null }, createdAt: { gte: windowStart, lte: startedAt } },
      orderBy: { createdAt: "asc" },
      select: { id: true, tenantId: true, merchantTransactionId: true, providerChargeId: true, status: true, amount: true },
    });
    let checked = 0;
    let differences = 0;
    let notChecked = 0;
    let lastError: string | null = null;
    for (const attempt of attempts) {
      const providerChargeId = attempt.providerChargeId as string;
      const base = {
        runId,
        tenantId: attempt.tenantId,
        attemptId: attempt.id,
        merchantTransactionId: attempt.merchantTransactionId,
        providerChargeId,
        ourStatus: attempt.status,
        ourAmount: attempt.amount,
      };
      let charge;
      try {
        charge = await provider.getCharge(providerChargeId);
      } catch (error) {
        // Falha de rede ou da API: fica «por verificar» e a volta continua. O resumo do erro fica na volta.
        notChecked += 1;
        lastError = paymentErrorSummary(error);
        await db.paymentReconciliationItem.create({ data: { ...base, result: "not_checked" } });
        continue;
      }
      const verdict = reconcileCharge({ merchantTransactionId: attempt.merchantTransactionId, status: attempt.status, amount: attempt.amount.toFixed(2) }, charge);
      checked += 1;
      if (verdict.result === "difference") differences += 1;
      await db.paymentReconciliationItem.create({
        data: {
          ...base,
          providerState: charge?.state ?? null,
          providerAmount: charge?.amount ?? null,
          feeAmount: charge?.feeAmount ?? null,
          result: verdict.result,
          kind: verdict.result === "difference" ? verdict.kind : null,
        },
      });
    }
    await db.paymentReconciliationRun.update({ where: { id: runId }, data: { status: "done", finishedAt: now(), checked, differences, notChecked, error: lastError } });
    return { outcome: "done", runId, checked, differences, notChecked };
  } catch (error) {
    await db.paymentReconciliationRun
      .update({ where: { id: runId }, data: { status: "failed", finishedAt: now(), error: paymentErrorSummary(error) } })
      .catch(() => undefined);
    return { outcome: "failed", runId };
  }
}
