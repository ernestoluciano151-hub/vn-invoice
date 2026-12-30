import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { PAYMENT_STATUS_LABELS, RUN_STATUS } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { reconciliationRun } from "@/modules/platform-admin/reconciliation-view";

export const metadata: Metadata = { title: "Volta da conciliação" };

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Luanda" });
const PROVIDER_STATE: Record<string, string> = { pending: "Por pagar", paid: "Paga", failed: "Falhada", expired: "Expirada", unknown: "Desconhecido" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const context = await requirePlatformPermission("payment.read");
  const { id } = await params;
  const run = await reconciliationRun(id);
  if (!run) notFound();

  return (
    <>
      <PageHeader
        title={`Conciliação de ${run.day}`}
        description={
          <>
            <Link href="/backoffice/pagamentos/conciliacao" className="text-slate-300 hover:underline">
              Conciliação
            </Link>{" "}
            · cobranças criadas desde {DATE.format(new Date(run.windowStart))}
          </>
        }
        actions={
          context.can("payment.export") && run.status !== "running" ? (
            <a href={`/backoffice/pagamentos/conciliacao/${run.id}/csv`} className="rounded-control bg-white px-3 py-2 text-xs font-semibold text-slate-900">
              Exportar CSV
            </a>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <StatusBadge tone={RUN_STATUS[run.status].tone}>{RUN_STATUS[run.status].label}</StatusBadge>
        <StatusBadge tone="neutral">{run.checked} comparadas</StatusBadge>
        <StatusBadge tone={run.differences ? "warning" : "success"}>{run.differences} com diferenças</StatusBadge>
        {run.notChecked > 0 && <StatusBadge tone="warning">{run.notChecked} sem resposta</StatusBadge>}
        {run.error && <StatusBadge tone="warning">{run.error}</StatusBadge>}
        {run.totalFees && <StatusBadge tone="neutral">comissões {formatMoney(run.totalFees)}</StatusBadge>}
      </div>
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Empresa</th>
              <th className="px-4 py-3 font-semibold">Referência</th>
              <th className="px-4 py-3 font-semibold">No VN INVOICE</th>
              <th className="px-4 py-3 font-semibold">Na EasyPay</th>
              <th className="px-4 py-3 font-semibold">O que não bate</th>
            </tr>
          </thead>
          <tbody>
            {run.items.map((i) => (
              <tr key={i.id} className="border-b border-white/40 last:border-0 align-top">
                <td className="px-4 py-3">
                  <Link href={`/backoffice/empresas/${i.tenantId}`} className="font-semibold text-primary hover:underline">
                    {i.tenantName}
                  </Link>
                </td>
                <td className="px-4 py-3 text-ink">{i.reference ?? "Sem referência"}</td>
                <td className="px-4 py-3 text-ink">
                  {PAYMENT_STATUS_LABELS[i.ourStatus] ?? i.ourStatus} · {formatMoney(i.ourAmount)}
                </td>
                <td className="px-4 py-3 text-ink">
                  {i.result === "not_checked" ? "Sem resposta" : i.providerState ? `${PROVIDER_STATE[i.providerState] ?? i.providerState} · ${i.providerAmount ? formatMoney(i.providerAmount) : ""}` : "Não encontrada"}
                </td>
                <td className="px-4 py-3 font-semibold text-warning-ink">{i.label}</td>
              </tr>
            ))}
            {!run.items.length && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-subtle">
                  Tudo bate certo nesta volta.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
      <p className="mt-3 text-[11px] text-ink-subtle">
        Uma diferença não se corrige aqui. Um pagamento que a EasyPay dá como pago continua a ser confirmado só pelo caminho automático, e o resto fica para rever com a EasyPay.
      </p>
    </>
  );
}
