"use client";

import { useState } from "react";
import { BarChart3, Table2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Money, formatMoney } from "@/modules/invoicing/domain/money";
import { change } from "@/modules/documents/domain/insights";

/** Paleta categórica validada (slot 1 e 2) contra a superfície dos cartões. */
const CURRENT = "#2a78d6";
const PREVIOUS = "#eb6834";

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const MONTH_NAMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/** Passo «redondo» para 4 linhas de grelha (1, 2, 2,5 ou 5 × 10ⁿ). Só serve para desenhar. */
function niceMax(max: number): { top: number; step: number } {
  if (max <= 0) return { top: 4, step: 1 };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return { top: step * 4, step };
}

/** Rótulo curto do eixo: 1,5 M · 250 mil · 900. */
function axisLabel(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} M`;
  if (v >= 1_000) return `${(v / 1_000).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} mil`;
  return String(v);
}

function changeLabel(current: string, previous: string): string | null {
  const c = change(new Money(current), new Money(previous));
  return c === null ? null : `${c.startsWith("-") ? "" : "+"}${c.replace(".", ",")}%`;
}

/**
 * Colunas por mês: ano em curso contra o ano anterior, numa escala linear
 * (o FactPlus usa escala logarítmica, que esconde as diferenças). Os meses que
 * ainda não chegaram ficam vazios em vez de aparecerem a zero.
 */
export function MonthlyChart({
  year,
  current,
  previous,
  lastMonth,
  label,
}: {
  year: number;
  current: readonly string[];
  previous: readonly string[];
  /** Último mês com dados do ano em curso (1 a 12). */
  lastMonth: number;
  label: string;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [active, setActive] = useState<number | null>(null);

  const values = [...current.slice(0, lastMonth), ...previous].map(Number);
  const { top, step } = niceMax(Math.max(...values));
  const ticks = [4, 3, 2, 1, 0].map((i) => i * step);
  const pct = (v: string) => `${Math.max(0, Math.min(100, (Number(v) / top) * 100))}%`;
  const hasData = values.some((v) => v !== 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex items-center gap-4 text-xs font-semibold text-ink-muted" aria-label="Legenda">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: CURRENT }} />
            {year}
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: PREVIOUS }} />
            {year - 1}
          </li>
        </ul>
        <button
          type="button"
          onClick={() => setView(view === "chart" ? "table" : "chart")}
          className="focus-ring inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs font-bold text-primary hover:underline"
        >
          {view === "chart" ? <Table2 aria-hidden className="size-3.5" /> : <BarChart3 aria-hidden className="size-3.5" />}
          {view === "chart" ? "Ver tabela" : "Ver gráfico"}
        </button>
      </div>

      {view === "table" ? (
        <div className="relative overflow-x-auto rounded-control border border-white/80 bg-white/35">
          <table className="w-full min-w-[420px] border-collapse text-left text-xs">
            <caption className="sr-only">{label} por mês</caption>
            <thead>
              <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                <th scope="col" className="px-3 py-2">Mês</th>
                <th scope="col" className="px-3 py-2 text-right">{year}</th>
                <th scope="col" className="px-3 py-2 text-right">{year - 1}</th>
                <th scope="col" className="px-3 py-2 text-right">Variação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/60">
              {MONTH_NAMES.map((m, i) => (
                <tr key={m}>
                  <th scope="row" className="px-3 py-2 font-semibold text-ink">{m}</th>
                  <td className="tabular px-3 py-2 text-right text-ink">{i < lastMonth ? formatMoney(current[i]) : "–"}</td>
                  <td className="tabular px-3 py-2 text-right text-ink-muted">{formatMoney(previous[i])}</td>
                  <td className="tabular px-3 py-2 text-right text-ink-muted">{(i < lastMonth && changeLabel(current[i], previous[i])) || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-2" role="group" aria-label={`${label} por mês, ${year} e ${year - 1}. A tabela tem os valores.`}>
          <div aria-hidden className="tabular flex h-48 flex-col justify-between pb-0 text-right text-[10px] text-ink-subtle">
            {ticks.map((t) => (
              <span key={t} className="-translate-y-1/2 leading-none first:translate-y-0 last:translate-y-0">
                {axisLabel(t)}
              </span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex h-48 flex-col justify-between">
              {ticks.map((t) => (
                <span key={t} className={cn("border-t", t === 0 ? "border-ink-faint/60" : "border-dashed border-slate-300/70")} />
              ))}
            </div>
            <div className="relative flex h-48 items-end">
              {MONTHS.map((m, i) => {
                const future = i >= lastMonth;
                return (
                  <div
                    key={m}
                    tabIndex={0}
                    aria-label={`${MONTH_NAMES[i]}: ${year} ${future ? "ainda por chegar" : formatMoney(current[i])}, ${year - 1} ${formatMoney(previous[i])}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    className={cn("focus-ring flex h-full flex-1 items-end justify-center gap-[2px] rounded-sm px-[2px]", active === i && "bg-slate-900/[0.04]")}
                  >
                    <span className="w-full max-w-6 rounded-t-[4px]" style={{ height: future ? 0 : pct(current[i]), background: CURRENT }} />
                    <span className="w-full max-w-6 rounded-t-[4px]" style={{ height: pct(previous[i]), background: PREVIOUS }} />
                  </div>
                );
              })}
            </div>
            <div aria-hidden className="mt-1.5 flex text-[10px] font-semibold text-ink-subtle">
              {MONTHS.map((m) => (
                <span key={m} className="flex-1 text-center">
                  {m}
                </span>
              ))}
            </div>
            {!hasData && (
              <p className="absolute inset-x-0 top-16 text-center text-xs font-semibold text-ink-subtle">Ainda sem valores para mostrar.</p>
            )}
            {active !== null && (
              <div
                role="tooltip"
                className={cn(
                  "pointer-events-none absolute top-0 z-10 w-max rounded-control border border-white/80 bg-white/95 px-3 py-2 text-xs shadow-lg",
                  active < 6 ? "ml-1" : "-ml-1 -translate-x-full",
                )}
                // Ao lado da coluna, para não tapar as barras do mês em foco.
                style={{ left: `${((active < 6 ? active + 1 : active) / 12) * 100}%` }}
              >
                <p className="mb-1 font-bold text-ink">{MONTH_NAMES[active]}</p>
                <p className="flex items-center gap-1.5 text-ink">
                  <span aria-hidden className="size-2 rounded-[2px]" style={{ background: CURRENT }} />
                  {year}: <span className="tabular font-bold">{active < lastMonth ? formatMoney(current[active]) : "ainda por chegar"}</span>
                </p>
                <p className="flex items-center gap-1.5 text-ink-muted">
                  <span aria-hidden className="size-2 rounded-[2px]" style={{ background: PREVIOUS }} />
                  {year - 1}: <span className="tabular font-semibold">{formatMoney(previous[active])}</span>
                </p>
                {active < lastMonth && changeLabel(current[active], previous[active]) && (
                  <p className="mt-1 text-ink-subtle">Variação: {changeLabel(current[active], previous[active])}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
