import { prisma } from "@/lib/server/prisma";
import { RECONCILE_KIND_LABELS, toCsv, type ReconcileKind } from "@/modules/payments/domain/reconcile";
import { PAYMENT_STATUS_LABELS } from "./domain/labels";

/**
 * Conciliação no backoffice (doc. 03 §3.2): as voltas diárias e as diferenças de cada uma. Só leitura. Uma
 * diferença não se «resolve» aqui: o pagamento continua a ser decidido pelo caminho automático (D-06).
 */
const STALE_MS = 2 * 3_600_000;

export type RunRow = {
  id: string;
  day: string;
  status: "running" | "done" | "failed" | "interrupted";
  startedAt: string;
  finishedAt: string | null;
  checked: number;
  differences: number;
  notChecked: number;
};

function runStatus(status: string, startedAt: Date, now: Date): RunRow["status"] {
  if (status === "running" && now.getTime() - startedAt.getTime() > STALE_MS) return "interrupted";
  return status as RunRow["status"];
}

export async function listReconciliationRuns(now = new Date()): Promise<RunRow[]> {
  const rows = await prisma.paymentReconciliationRun.findMany({ orderBy: { day: "desc" }, take: 30 });
  return rows.map((r) => ({
    id: r.id,
    day: r.day,
    status: runStatus(r.status, r.startedAt, now),
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    checked: r.checked,
    differences: r.differences,
    notChecked: r.notChecked,
  }));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function runItems(runId: string, onlyDifferences: boolean) {
  return prisma.paymentReconciliationItem.findMany({
    where: { runId, ...(onlyDifferences ? { result: { not: "match" } } : {}) },
    orderBy: { createdAt: "asc" },
    include: { tenant: { select: { name: true } }, attempt: { select: { referenceNumber: true, createdAt: true } } },
  });
}

export function kindLabel(kind: string | null, result: string): string {
  if (result === "not_checked") return "Sem resposta da EasyPay nesta volta";
  if (result === "match") return "Bate certo";
  return RECONCILE_KIND_LABELS[kind as ReconcileKind] ?? "Diferença";
}

export async function reconciliationRun(id: string, now = new Date()) {
  if (!UUID.test(id)) return null;
  const run = await prisma.paymentReconciliationRun.findUnique({ where: { id } });
  if (!run) return null;
  const items = await runItems(id, true);
  const fees = await prisma.paymentReconciliationItem.aggregate({ where: { runId: id }, _sum: { feeAmount: true } });
  return {
    id: run.id,
    day: run.day,
    status: runStatus(run.status, run.startedAt, now),
    windowStart: run.windowStart.toISOString(),
    checked: run.checked,
    differences: run.differences,
    notChecked: run.notChecked,
    error: run.error,
    totalFees: fees._sum.feeAmount?.toFixed(2) ?? null,
    items: items.map((i) => ({
      id: i.id,
      tenantId: i.tenantId,
      tenantName: i.tenant.name,
      attemptId: i.attemptId,
      reference: i.attempt.referenceNumber,
      ourStatus: i.ourStatus,
      ourAmount: i.ourAmount.toFixed(2),
      providerState: i.providerState,
      providerAmount: i.providerAmount?.toFixed(2) ?? null,
      result: i.result,
      label: kindLabel(i.kind, i.result),
    })),
  };
}

const PROVIDER_STATE_LABELS: Record<string, string> = { pending: "Por pagar", paid: "Paga", failed: "Falhada", expired: "Expirada", unknown: "Desconhecido" };

/** O CSV de uma volta: todas as cobranças comparadas, com a comissão. Sem NIF, telefone nem dados do pagador. */
export async function reconciliationCsv(id: string): Promise<{ day: string; csv: string; rows: number } | null> {
  if (!UUID.test(id)) return null;
  const run = await prisma.paymentReconciliationRun.findUnique({ where: { id }, select: { day: true } });
  if (!run) return null;
  const items = await runItems(id, false);
  const rows = [
    ["Dia da conciliação", "Empresa", "Identificador da transacção", "Cobrança EasyPay", "Referência", "Criada a", "Estado no VN INVOICE", "Valor no VN INVOICE", "Estado na EasyPay", "Valor na EasyPay", "Comissão", "Resultado"],
    ...items.map((i) => [
      run.day,
      i.tenant.name,
      i.merchantTransactionId,
      i.providerChargeId,
      i.attempt.referenceNumber,
      i.attempt.createdAt.toISOString(),
      PAYMENT_STATUS_LABELS[i.ourStatus] ?? i.ourStatus,
      i.ourAmount.toFixed(2),
      i.providerState ? (PROVIDER_STATE_LABELS[i.providerState] ?? i.providerState) : "",
      i.providerAmount?.toFixed(2) ?? "",
      i.feeAmount?.toFixed(2) ?? "",
      kindLabel(i.kind, i.result),
    ]),
  ];
  return { day: run.day, csv: toCsv(rows), rows: items.length };
}
