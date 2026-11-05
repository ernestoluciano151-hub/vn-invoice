import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { paymentProvider } from "@/lib/server/payments";
import { RECONCILE_FROM_HOUR, RECONCILE_WINDOW_DAYS } from "@/modules/payments/domain/reconcile";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { listReconciliationRuns } from "@/modules/platform-admin/reconciliation-view";
import { RUN_STATUS } from "@/modules/platform-admin/domain/labels";

export const metadata: Metadata = { title: "Conciliação" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

export default async function Page() {
  const context = await requirePlatformPermission("payment.read");
  const runs = await listReconciliationRuns();
  const apiReady = paymentProvider() !== null;
  const canExport = context.can("payment.export");

  return (
    <>
      <PageHeader
        title="Conciliação"
        description={
          <>
            <Link href="/backoffice/pagamentos" className="text-slate-300 hover:underline">
              Pagamentos
            </Link>{" "}
            · Todos os dias, a partir das {RECONCILE_FROM_HOUR}h, comparamos cada cobrança dos últimos {RECONCILE_WINDOW_DAYS} dias com a EasyPay. Só compara: nenhum pagamento muda por causa disto.
          </>
        }
      />
      {!apiReady && (
        <p role="status" className="mb-4 rounded-control bg-amber-50/90 px-3 py-2 text-xs font-semibold text-warning-ink">
          A ligação à API da EasyPay não está configurada neste servidor, por isso a conciliação não corre. Começa sozinha no dia em que as credenciais forem postas.
        </p>
      )}
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Dia</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 font-semibold">Comparadas</th>
              <th className="px-4 py-3 font-semibold">Diferenças</th>
              <th className="px-4 py-3 font-semibold">Sem resposta</th>
              <th className="px-4 py-3 font-semibold">Terminou</th>
              <th className="px-4 py-3 font-semibold"><span className="sr-only">Acções</span></th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className="border-b border-white/40 last:border-0">
                <td className="px-4 py-3">
                  <Link href={`/backoffice/pagamentos/conciliacao/${r.id}`} className="font-semibold text-primary hover:underline">
                    {r.day}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge tone={RUN_STATUS[r.status].tone}>{RUN_STATUS[r.status].label}</StatusBadge>
                </td>
                <td className="px-4 py-3 text-ink">{r.checked}</td>
                <td className="px-4 py-3">{r.differences ? <StatusBadge tone="warning">{r.differences}</StatusBadge> : <span className="text-ink">0</span>}</td>
                <td className="px-4 py-3 text-ink">{r.notChecked}</td>
                <td className="px-4 py-3 text-ink-muted">{r.finishedAt ? DATE_TIME.format(new Date(r.finishedAt)) : "Ainda não"}</td>
                <td className="px-4 py-3 text-right">
                  {canExport && r.status !== "running" && (
                    <a href={`/backoffice/pagamentos/conciliacao/${r.id}/csv`} className="font-semibold text-primary hover:underline">
                      Exportar CSV
                    </a>
                  )}
                </td>
              </tr>
            ))}
            {!runs.length && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-subtle">
                  Ainda não houve nenhuma volta de conciliação.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
      <p className="mt-3 text-[11px] text-ink-subtle">
        Comparamos as cobranças que a app criou. Uma cobrança feita na conta EasyPay por fora da app não aparece aqui: a documentação da EasyPay não explica como listar as cobranças por data, e a pergunta já foi feita.
      </p>
    </>
  );
}
