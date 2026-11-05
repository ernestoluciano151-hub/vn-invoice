import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { COMPANY_FILTERS, isCompanyFilter, listCompanies } from "@/modules/platform-admin/companies-store";
import { STATUS_LABELS, STATUS_TONES } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Empresas" };

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Luanda" });

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; estado?: string; pagina?: string }> }) {
  await requirePlatformPermission("company.read");
  const params = await searchParams;
  const status = isCompanyFilter(params.estado) ? params.estado : "all";
  const q = (params.q ?? "").slice(0, 100);
  const result = await listCompanies({ q, status, page: Number(params.pagina) || 1 });
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const link = (page: number) => `/backoffice/empresas?${new URLSearchParams({ ...(q ? { q } : {}), estado: status, pagina: String(page) })}`;

  return (
    <>
      <PageHeader title="Empresas" description={`${result.total} ${result.total === 1 ? "empresa" : "empresas"}. Procure pelo nome, NIF ou email de quem lá trabalha.`} />
      <GlassCard className="mb-4">
        <form className="flex flex-wrap items-end gap-3" action="/backoffice/empresas">
          <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-semibold text-ink-muted">
            Procurar
            <input name="q" defaultValue={q} className="rounded-control border border-white/80 bg-white/70 px-3 py-2 text-sm text-ink" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
            Estado
            <select name="estado" defaultValue={status} className="rounded-control border border-white/80 bg-white/70 px-3 py-2 text-sm text-ink">
              {COMPANY_FILTERS.map((f) => (
                <option key={f} value={f}>
                  {STATUS_LABELS[f]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="focus-ring rounded-control bg-primary px-4 py-2 text-sm font-semibold text-white">
            Procurar
          </button>
        </form>
      </GlassCard>
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Empresa</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 font-semibold">Plano</th>
              <th className="px-4 py-3 font-semibold">Fim</th>
              <th className="px-4 py-3 font-semibold">Pessoas</th>
              <th className="px-4 py-3 font-semibold">Criada</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => {
              const end = row.status === "trialing" ? row.trialEndsAt : row.periodEndsAt;
              return (
                <tr key={row.id} className="border-b border-white/40 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/backoffice/empresas/${row.id}`} className="font-semibold text-primary hover:underline">
                      {row.name}
                    </Link>
                    <p className="text-ink-subtle">
                      {row.taxId ? `NIF ${row.taxId}` : "Sem NIF"}
                      {row.ownerEmail ? ` · ${row.ownerEmail}` : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {row.status ? <StatusBadge tone={STATUS_TONES[row.status]}>{STATUS_LABELS[row.status]}</StatusBadge> : <StatusBadge>{STATUS_LABELS.no_subscription}</StatusBadge>}
                  </td>
                  <td className="px-4 py-3 text-ink">{row.planName ?? (row.status === "trialing" ? "Experiência" : "Nenhum")}</td>
                  <td className="px-4 py-3 text-ink-muted">{end ? DATE.format(new Date(end)) : "Sem data"}</td>
                  <td className="px-4 py-3 text-ink-muted">{row.members}</td>
                  <td className="px-4 py-3 text-ink-muted">{DATE.format(new Date(row.createdAt))}</td>
                </tr>
              );
            })}
            {!result.rows.length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-subtle">
                  Nenhuma empresa com estes filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
      {pages > 1 && (
        <nav aria-label="Páginas" className="mt-4 flex items-center justify-center gap-3 text-xs text-slate-300">
          {result.page > 1 && <Link href={link(result.page - 1)} className="font-semibold text-white hover:underline">Anterior</Link>}
          <span>
            Página {result.page} de {pages}
          </span>
          {result.page < pages && <Link href={link(result.page + 1)} className="font-semibold text-white hover:underline">Seguinte</Link>}
        </nav>
      )}
    </>
  );
}
