import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { DELETION_FILTERS, isDeletionFilter, listDeletionRequests } from "@/modules/platform-admin/deletions-view";

export const metadata: Metadata = { title: "Pedidos de eliminação" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const FILTER_LABELS: Record<string, string> = { pending: "Por tratar", cancelled: "Cancelados pelo cliente", all: "Todos" };

export default async function Page({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  await requirePlatformPermission("deletion.read");
  const { estado } = await searchParams;
  const filter = isDeletionFilter(estado) ? estado : "pending";
  const rows = await listDeletionRequests(filter);

  return (
    <>
      <PageHeader
        title="Pedidos de eliminação"
        description="Os pedidos que os proprietários fizeram nas definições. Daqui não se apaga nada: os documentos fiscais e os registos obrigatórios ficam guardados pelo prazo legal, que ainda aguarda a confirmação do jurista."
      />
      <nav aria-label="Filtrar por estado" className="mb-4 flex flex-wrap gap-1.5">
        {DELETION_FILTERS.map((f) => (
          <Link
            key={f}
            href={`/backoffice/eliminacoes?estado=${f}`}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${f === filter ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10"}`}
          >
            {FILTER_LABELS[f]}
          </Link>
        ))}
      </nav>
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Empresa</th>
              <th className="px-4 py-3 font-semibold">Pedido por</th>
              <th className="px-4 py-3 font-semibold">Feito</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 font-semibold">Notas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-white/40 align-top last:border-0">
                <td className="px-4 py-3">
                  <Link href={`/backoffice/eliminacoes/${r.id}`} className="font-semibold text-primary hover:underline">
                    {r.tenantName}
                  </Link>
                </td>
                <td className="px-4 py-3 text-ink">
                  {r.requestedBy}
                  {r.hasReason && <p className="text-ink-subtle">deixou um motivo</p>}
                </td>
                <td className="px-4 py-3 text-ink-muted">{DATE_TIME.format(new Date(r.createdAt))}</td>
                <td className="px-4 py-3">
                  {r.status === "pending" ? <StatusBadge tone="warning">Por tratar</StatusBadge> : <StatusBadge tone="neutral">Cancelado pelo cliente</StatusBadge>}
                </td>
                <td className="px-4 py-3 text-ink-muted">{r.notes}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-subtle">
                  Nenhum pedido com este estado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
    </>
  );
}
