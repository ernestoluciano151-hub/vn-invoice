import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { AUDIT_GROUPS, isAuditGroup, listPlatformAudit } from "@/modules/platform-admin/audit-view";
import { isPlatformRole, PLATFORM_ROLE_LABELS } from "@/modules/platform-admin/domain/permissions";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Auditoria" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Africa/Luanda" });
const GROUP_LABELS: Record<string, string> = { all: "Tudo", platform: "Entradas", team: "Equipa", company: "Empresas", payment: "Pagamentos", promo: "Códigos", note: "Notas", agt: "AGT" };

export default async function Page({ searchParams }: { searchParams: Promise<{ grupo?: string; antes?: string }> }) {
  await requirePlatformPermission("audit.read");
  const { grupo, antes } = await searchParams;
  const group = isAuditGroup(grupo) ? grupo : "all";
  const { rows, next } = await listPlatformAudit(group, antes);

  return (
    <>
      <PageHeader title="Auditoria" description="Tudo o que a equipa fez no backoffice, do mais recente para o mais antigo. Este registo só se acrescenta: ninguém o edita nem apaga." />
      <nav aria-label="Filtrar por tipo" className="mb-4 flex flex-wrap gap-1.5">
        {AUDIT_GROUPS.map((g) => (
          <Link
            key={g}
            href={`/backoffice/auditoria?grupo=${g}`}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${g === group ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10"}`}
          >
            {GROUP_LABELS[g]}
          </Link>
        ))}
      </nav>
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[860px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Quando</th>
              <th className="px-4 py-3 font-semibold">Quem</th>
              <th className="px-4 py-3 font-semibold">O quê</th>
              <th className="px-4 py-3 font-semibold">Sobre</th>
              <th className="px-4 py-3 font-semibold">Motivo</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-white/40 align-top last:border-0">
                <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{DATE_TIME.format(new Date(r.at))}</td>
                <td className="px-4 py-3 text-ink">
                  {r.actor}
                  {r.actorRole && <p className="text-ink-subtle">{isPlatformRole(r.actorRole) ? PLATFORM_ROLE_LABELS[r.actorRole] : r.actorRole}</p>}
                </td>
                <td className="px-4 py-3 text-ink">
                  {r.actionLabel && <p className="font-semibold">{r.actionLabel}</p>}
                  <p className={r.actionLabel ? "font-mono text-[11px] text-ink-subtle" : "font-mono text-[11px]"}>{r.action}</p>
                </td>
                <td className="px-4 py-3 text-ink-muted">
                  {r.tenantId ? (
                    <Link href={`/backoffice/empresas/${r.tenantId}`} className="font-semibold text-primary hover:underline">
                      {r.tenantName ?? "Empresa"}
                    </Link>
                  ) : (
                    r.target ?? ""
                  )}
                </td>
                <td className="max-w-[18rem] whitespace-pre-wrap px-4 py-3 text-ink-muted">{r.reason ?? ""}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-subtle">
                  Nada registado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
      {next && (
        <Link href={`/backoffice/auditoria?grupo=${group}&antes=${next}`} className="mt-4 inline-block text-xs font-semibold text-slate-300 hover:underline">
          Ver os mais antigos
        </Link>
      )}
    </>
  );
}
