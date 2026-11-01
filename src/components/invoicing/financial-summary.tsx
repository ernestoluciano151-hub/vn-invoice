"use client";

import type { ReactNode } from "react";
import { Calculator, Eye, Save, Send } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import type { DocumentTotals } from "@/modules/invoicing/domain/calculate";
import { formatMoney, Money } from "@/modules/invoicing/domain/money";
import { kwanzaAmountInWords } from "@/modules/invoicing/domain/amount-in-words";

function Row({ label, value, tone }: { label: ReactNode; value: string; tone?: "danger" | "muted" }) {
  return (
    <div className="flex items-center justify-between gap-3 text-ink-muted">
      <span className="font-medium">{label}</span>
      <span
        className={
          tone === "danger" ? "tabular font-bold text-danger-ink" : tone === "muted" ? "tabular font-medium text-ink-faint" : "tabular font-semibold text-ink"
        }
      >
        {value}
      </span>
    </div>
  );
}

export function FinancialSummary({
  totals,
  onIssue,
  onPreview,
  onSaveDraft,
  issuing,
  errorCount,
  issueLabel,
  totalLabel = "Total a pagar",
}: {
  totals: DocumentTotals;
  onIssue: () => void;
  onPreview: () => void;
  onSaveDraft: () => void;
  issuing: boolean;
  errorCount: number;
  /** Ex.: "Emitir pró-forma". */
  issueLabel: string;
  totalLabel?: string;
}) {
  const hasDiscount = new Money(totals.discountTotal).gt(0);
  return (
    <section id="financial-summary" aria-labelledby="summary-title" className="glass glass-specular flex flex-col gap-4 rounded-glass p-5 sm:p-6">
      <div className="flex items-center justify-between border-b border-white/60 pb-2">
        <div className="flex items-center gap-2">
          <div aria-hidden className="flex size-7 items-center justify-center rounded-xl bg-blue-500/15 text-primary">
            <Calculator className="size-4" />
          </div>
          <h2 id="summary-title" className="font-display text-sm font-bold text-ink">
            Resumo de valores
          </h2>
        </div>
        <span className="glass-subtle rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
          Moeda: AOA (Kz)
        </span>
      </div>

      <div className="flex flex-col gap-2 text-xs">
        <Row label="Subtotal" value={formatMoney(totals.subtotal)} />
        <Row label="Descontos" value={hasDiscount ? `-${formatMoney(totals.discountTotal)}` : formatMoney("0")} tone={hasDiscount ? "danger" : undefined} />
        {totals.taxes.length > 0 && (
          <div className="glass-subtle my-1 flex flex-col gap-1.5 rounded-control bg-white/45 p-3">
            {totals.taxes.map((t) => (
              <div key={t.taxRateId} className="flex items-center justify-between text-[11px] text-ink-muted">
                <span>
                  {t.label} (base {formatMoney(t.base)})
                </span>
                <span className="tabular font-bold text-ink">{formatMoney(t.tax)}</span>
              </div>
            ))}
          </div>
        )}
        <Row label="IVA" value={formatMoney(totals.taxTotal)} />
      </div>

      <div className="relative flex flex-col gap-1 overflow-hidden rounded-control border border-blue-500/25 bg-gradient-to-br from-blue-600/10 via-cyan-500/10 to-transparent p-4">
        <div aria-hidden className="pointer-events-none absolute -bottom-4 -right-4 size-24 rounded-full bg-blue-500/10 blur-xl" />
        <div className="relative flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="font-display text-xs font-extrabold uppercase tracking-wider text-blue-900">{totalLabel}</span>
          <output aria-live="polite" className="tabular font-display text-2xl font-extrabold tracking-tight text-blue-900 sm:text-3xl">
            {formatMoney(totals.total)}
          </output>
        </div>
        {(() => {
          const words = kwanzaAmountInWords(totals.total);
          return words && <p className="relative text-[11px] italic text-ink-subtle">{words}</p>;
        })()}
      </div>

      <div className="flex flex-col gap-2.5 pt-1">
        <GlassButton variant="accent" size="lg" onClick={onIssue} loading={issuing} className="w-full">
          <Send aria-hidden className="size-4" />
          {issueLabel}
        </GlassButton>
        {errorCount > 0 && (
          <p role="alert" className="text-center text-[11px] font-semibold text-danger-ink">
            {errorCount === 1 ? "1 campo precisa de correcção." : `${errorCount} campos precisam de correcção.`}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <GlassButton onClick={onPreview}>
            <Eye aria-hidden className="size-4 text-primary" />
            Pré-visualizar
          </GlassButton>
          <GlassButton onClick={onSaveDraft}>
            <Save aria-hidden className="size-4 text-ink-subtle" />
            Guardar rascunho
          </GlassButton>
        </div>
      </div>
    </section>
  );
}
