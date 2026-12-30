import type { Metadata } from "next";
import Link from "next/link";
import { RecheckButton } from "@/components/backoffice/recheck-button";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { currentPaymentIncident } from "@/lib/server/payments";
import { failureLabel, incidentSentence } from "@/modules/payments/domain/incident";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { DURATION_LABELS, PAYMENT_STATUS_LABELS } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { isPaymentFilter, listPayments, PAYMENT_FILTERS } from "@/modules/platform-admin/payments-view";

export const metadata: Metadata = { title: "Pagamentos" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const TONES: Record<string, "success" | "warning" | "danger" | "neutral" | "info"> = { pending: "info", paid: "success", failed: "danger", expired: "neutral", discrepancy: "warning" };

export default async function Page({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const context = await requirePlatformPermission("payment.read");
  const { estado } = await searchParams;
  const filter = isPaymentFilter(estado) ? estado : "all";
  const rows = await listPayments(filter);
  const incident = await currentPaymentIncident();
  const canRecheck = context.can("payment.recheck");

  return (
    <>
      <PageHeader
        title="Pagamentos"
        description="Referências da EasyPay. A confirmação é só automática: nenhum botão marca um pagamento como pago. A reconsulta pergunta outra vez à EasyPay."
        actions={
          <Link href="/backoffice/pagamentos/conciliacao" className="rounded-control bg-white px-3 py-2 text-xs font-semibold text-slate-900">
            Conciliação diária
          </Link>
        }
      />
      {incident && (
        <p role="status" className="mb-4 rounded-control bg-amber-50/90 px-3 py-2 text-xs font-semibold text-warning-ink">
          {incidentSentence(incident.kind, incident.failure, incident.startedAt)} Erro: {failureLabel(incident.failure)}.
        </p>
      )}
      <nav aria-label="Filtrar por estado" className="mb-4 flex flex-wrap gap-1.5">
        {PAYMENT_FILTERS.map((f) => (
          <Link
            key={f}
            href={`/backoffice/pagamentos?estado=${f}`}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${f === filter ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10"}`}
          >
            {f === "all" ? "Todos" : PAYMENT_STATUS_LABELS[f]}
          </Link>
        ))}
      </nav>
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Empresa</th>
              <th className="px-4 py-3 font-semibold">Pedido</th>
              <th className="px-4 py-3 font-semibold">Valor</th>
              <th className="px-4 py-3 font-semibold">Referência</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 font-semibold">Criada</th>
              <th className="px-4 py-3 font-semibold"><span className="sr-only">Acções</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-b border-white/40 last:border-0 align-top">
                <td className="px-4 py-3">
                  <Link href={`/backoffice/empresas/${p.tenantId}`} className="font-semibold text-primary hover:underline">
                    {p.tenantName}
                  </Link>
                </td>
                <td className="px-4 py-3 text-ink">
                  {p.plan} · {DURATION_LABELS[p.duration] ?? p.duration}
                </td>
                <td className="px-4 py-3 text-ink">
                  {formatMoney(p.amount)}
                  {p.fee && <p className="text-ink-subtle">comissão {formatMoney(p.fee)}</p>}
                </td>
                <td className="px-4 py-3 text-ink">
                  {p.reference ? `${p.entity ?? ""} ${p.reference}`.trim() : "Sem referência"}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge tone={TONES[p.status] ?? "neutral"}>{PAYMENT_STATUS_LABELS[p.status] ?? p.status}</StatusBadge>
                  {p.discrepancyReason && <p className="mt-1 text-ink-subtle">{p.discrepancyReason}</p>}
                </td>
                <td className="px-4 py-3 text-ink-muted">
                  {DATE_TIME.format(new Date(p.createdAt))}
                  {p.checkedAt && <p className="text-ink-subtle">consultada {DATE_TIME.format(new Date(p.checkedAt))}</p>}
                </td>
                <td className="px-4 py-3 text-right">{canRecheck && p.status === "pending" && <RecheckButton attemptId={p.id} />}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-subtle">
                  Nenhum pagamento com este estado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
    </>
  );
}
