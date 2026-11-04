import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { supportIndicators } from "@/lib/server/support-reports";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { formatDuration, type PeriodSummary } from "@/modules/support/reports";

export const metadata: Metadata = { title: "Suporte" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

export default async function Page() {
  await requirePlatformPermission("support.read");
  const indicators = await supportIndicators();
  const chatwootUrl = process.env.CHATWOOT_ENABLED === "true" ? process.env.CHATWOOT_BASE_URL?.trim().replace(/\/+$/, "") : null;

  return (
    <>
      <PageHeader
        title="Suporte"
        description="Resumo do atendimento, lido dos relatórios do Chatwoot. As conversas, as equipas e as regras de distribuição gerem-se no próprio Chatwoot."
        actions={
          chatwootUrl ? (
            <a href={chatwootUrl} target="_blank" rel="noopener noreferrer" className="rounded-control bg-white px-3 py-2 text-xs font-semibold text-slate-900">
              Abrir o Chatwoot
            </a>
          ) : null
        }
      />
      {indicators.state === "off" && (
        <GlassCard>
          <p className="text-sm font-semibold text-ink">Os relatórios do Chatwoot ainda não estão ligados a este servidor.</p>
          <p className="mt-1 text-xs text-ink-muted">Falta: {indicators.missing.join(", ")}. Enquanto isso, veja os números no próprio Chatwoot.</p>
        </GlassCard>
      )}
      {indicators.state === "error" && (
        <GlassCard>
          <p className="text-sm font-semibold text-danger-ink">Não foi possível ler os relatórios do Chatwoot.</p>
          <p className="mt-1 text-xs text-ink-muted">
            {indicators.message} Tentamos outra vez daqui a 5 minutos. Última tentativa: {DATE_TIME.format(new Date(indicators.at))}.
          </p>
        </GlassCard>
      )}
      {indicators.state === "ok" && (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            <Tile label="Conversas abertas" value={indicators.data.open} />
            <Tile label="Sem resposta" value={indicators.data.unattended} hint="Abertas e ainda sem resposta da equipa" />
            <Tile label="Sem ninguém atribuído" value={indicators.data.unassigned} />
          </div>
          <GlassCard className="overflow-x-auto p-0 sm:p-0">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-ink-muted">
                <tr className="border-b border-white/60">
                  <th className="px-4 py-3 font-semibold">Últimos {indicators.data.days} dias</th>
                  <th className="px-4 py-3 font-semibold">Agora</th>
                  <th className="px-4 py-3 font-semibold">{indicators.data.days} dias antes</th>
                </tr>
              </thead>
              <tbody>
                <Row label="Conversas" pick={(p) => count(p.conversations)} data={indicators.data} />
                <Row label="Resolvidas" pick={(p) => count(p.resolutions)} data={indicators.data} />
                <Row label="Tempo médio até à primeira resposta" pick={(p) => formatDuration(p.avgFirstResponse)} data={indicators.data} />
                <Row label="Tempo médio até resolver" pick={(p) => formatDuration(p.avgResolution)} data={indicators.data} />
              </tbody>
            </table>
          </GlassCard>
          <p className="mt-3 text-[11px] text-ink-subtle">Lido às {DATE_TIME.format(new Date(indicators.data.fetchedAt))}. Os números ficam guardados 5 minutos. Os tempos contam as horas todas, não só o horário de trabalho.</p>
        </>
      )}
    </>
  );
}

function count(value: number | null) {
  return value === null ? "Sem dados" : String(value);
}

function Tile({ label, value, hint }: { label: string; value: number | null; hint?: string }) {
  return (
    <GlassCard>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold text-ink">{value ?? "Sem dados"}</p>
      {hint && <p className="mt-1 text-[11px] text-ink-subtle">{hint}</p>}
    </GlassCard>
  );
}

function Row({ label, pick, data }: { label: string; pick: (p: PeriodSummary) => string; data: { current: PeriodSummary; previous: PeriodSummary } }) {
  return (
    <tr className="border-b border-white/40 last:border-0">
      <td className="px-4 py-3 text-ink-muted">{label}</td>
      <td className="px-4 py-3 font-semibold text-ink">{pick(data.current)}</td>
      <td className="px-4 py-3 text-ink">{pick(data.previous)}</td>
    </tr>
  );
}
