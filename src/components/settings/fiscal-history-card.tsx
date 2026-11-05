"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { loadFiscalHistory, type FiscalHistoryView } from "@/app/app/(workspace)/settings/fiscal-history-actions";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { cn } from "@/lib/cn";

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

/**
 * Histórico do perfil fiscal (D-30): quem mudou o NIF, o nome, o regime de IVA ou a taxa sugerida, quando, e
 * de que valor para qual. Só consulta. Volta a carregar sempre que o separador Empresa é montado de novo
 * (depois de guardar, o separador leva uma `key` nova).
 */
export function FiscalHistoryCard({ className }: { className?: string }) {
  const [view, setView] = useState<FiscalHistoryView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadFiscalHistory().then((result) => {
      if (cancelled) return;
      if (result.ok) setView(result.value);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!view && !error) return null;

  return (
    <GlassCard className={cn("flex flex-col gap-3", className)}>
      <SectionHeader
        icon={<History className="size-5" />}
        tone="indigo"
        title="Histórico fiscal"
        description="Cada mudança ao NIF, ao nome, ao regime de IVA ou à taxa sugerida fica aqui, com quem a fez e quando. Este registo não se altera nem se apaga."
      />
      {error && <p className="text-xs font-semibold text-danger-ink">{error}</p>}
      {view &&
        (view.entries.length ? (
          <ol className="flex flex-col divide-y divide-white/60 text-xs" aria-label="Alterações ao perfil fiscal, das mais recentes para as mais antigas">
            {view.entries.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
                <p className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold text-ink">{e.who}</span>
                  <time dateTime={e.at} className="text-ink-subtle tabular">
                    {DATE_TIME.format(new Date(e.at))}
                  </time>
                </p>
                <ul className="flex flex-col gap-0.5">
                  {e.lines.map((l) => (
                    <li key={l.field} className="text-ink-muted">
                      <span className="text-ink">{l.label}:</span> {l.from ?? <em className="text-ink-subtle">sem valor</em>}{" "}
                      <span aria-hidden="true">→</span><span className="sr-only">passou a</span> {l.to ?? <em className="text-ink-subtle">sem valor</em>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-xs text-ink-subtle">Ainda não há alterações registadas. As mudanças feitas a partir de 4 de Novembro de 2026 aparecem aqui.</p>
        ))}
      {view?.hasMore && <p className="text-[11px] text-ink-subtle">Mostramos as 50 alterações mais recentes.</p>}
    </GlassCard>
  );
}
