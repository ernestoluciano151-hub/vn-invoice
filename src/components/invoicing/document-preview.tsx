"use client";

import { FileText, Printer, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { GlassButton } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/modal";
import { DEMO_COMPANY } from "@/lib/demo/fixtures";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";
import type { DocumentTotals } from "@/modules/invoicing/domain/calculate";
import { formatMoney, formatQuantity, parseDecimalInput } from "@/modules/invoicing/domain/money";
import { kwanzaAmountInWords } from "@/modules/invoicing/domain/amount-in-words";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { PAYMENT_METHODS, formatDateIso } from "@/modules/invoicing/config/commercial-terms";

type Props = { draft: InvoiceDraft; totals: DocumentTotals };

const DRAFT_MARK = "RASCUNHO — SEM VALOR FISCAL";

/** Documento A4 renderizado a partir dos dados reais do formulário. */
function A4Document({ draft, totals, compact }: Props & { compact?: boolean }) {
  const type = getDocumentType(draft.documentType);
  const method = PAYMENT_METHODS.find((m) => m.id === draft.paymentMethodId)?.label;
  const visibleLines = draft.lines.filter((l) => l.description.trim() || l.unitPrice.trim());
  const shown = compact ? visibleLines.slice(0, 4) : visibleLines;

  return (
    <article
      aria-label="Pré-visualização do documento"
      className={cn(
        "relative flex flex-col overflow-hidden bg-white text-slate-900",
        compact ? "gap-3 rounded-control p-4 text-[11px] shadow-inner" : "print-area aspect-[210/297] w-full gap-5 rounded-md p-[6%] text-[12px] shadow-xl",
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      >
        <span className={cn("-rotate-[28deg] whitespace-nowrap font-display font-extrabold tracking-widest text-slate-900/[0.05]", compact ? "text-2xl" : "text-5xl")}>
          {DRAFT_MARK}
        </span>
      </div>

      <header className="relative flex items-start justify-between gap-3 border-b border-slate-100 pb-2.5">
        <div className="min-w-0">
          <p className={cn("font-display font-bold leading-tight", compact ? "text-sm" : "text-lg")}>{DEMO_COMPANY.name}</p>
          <p className="text-slate-400">
            {DEMO_COMPANY.taxId ? `NIF ${DEMO_COMPANY.taxId}` : "NIF por configurar"} · {DEMO_COMPANY.city}, {DEMO_COMPANY.country}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn("font-display font-extrabold uppercase leading-tight text-primary", compact ? "text-sm" : "text-lg")}>{type.label}</p>
          <p className="tabular font-bold text-slate-700">Nº atribuído na emissão</p>
          <p className="text-[10px] font-medium uppercase text-slate-400">{type.nonFiscal ? "Sem valor fiscal" : "Rascunho"}</p>
        </div>
      </header>

      <div className="relative grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Cliente</p>
          <p className="truncate font-bold">{draft.customer?.name || "—"}</p>
          <p className="tabular text-slate-500">{draft.customer?.taxId ? `NIF ${draft.customer.taxId}` : "Sem NIF"}</p>
          {!compact && draft.customer?.address && (
            <p className="text-slate-500">
              {[draft.customer.address, draft.customer.municipality, draft.customer.province, draft.customer.country].filter(Boolean).join(", ")}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Emissão / vencimento</p>
          <p className="tabular font-bold">
            {formatDateIso(draft.issueDate)} / {formatDateIso(draft.dueDate)}
          </p>
          <p className="text-slate-500">{method}</p>
        </div>
      </div>

      <div className="relative flex flex-col gap-1">
        <div className="flex justify-between border-b border-slate-100 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Descrição</span>
          <span>Total líq.</span>
        </div>
        {shown.length === 0 && <p className="py-1 text-slate-400">Sem linhas preenchidas.</p>}
        {shown.map((l) => {
          const i = draft.lines.indexOf(l);
          const qty = parseDecimalInput(l.quantity);
          return (
            <div key={l.key} className="flex justify-between gap-2 py-0.5 text-slate-700">
              <span className="truncate">
                {l.description || "(sem descrição)"}
                {qty && ` · ${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}`}
              </span>
              <span className="tabular shrink-0 font-semibold text-slate-900">{formatMoney(totals.lines[i]?.base ?? "0")}</span>
            </div>
          );
        })}
        {compact && visibleLines.length > shown.length && (
          <p className="text-slate-400">+ {visibleLines.length - shown.length} linha(s)</p>
        )}
      </div>

      <footer className={cn("relative flex flex-col gap-1 border-t border-slate-100 pt-2", !compact && "mt-auto")}>
        {!compact && (
          <>
            <div className="flex justify-between text-slate-500"><span>Subtotal</span><span className="tabular">{formatMoney(totals.subtotal)}</span></div>
            <div className="flex justify-between text-slate-500"><span>Descontos</span><span className="tabular">{formatMoney(totals.discountTotal)}</span></div>
            <div className="flex justify-between text-slate-500"><span>Impostos</span><span className="tabular">{formatMoney(totals.taxTotal)}</span></div>
          </>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] font-bold uppercase text-slate-400">Total</span>
          <span className={cn("tabular font-bold text-blue-900", compact ? "text-xs" : "text-base")}>{formatMoney(totals.total)}</span>
        </div>
        {!compact && kwanzaAmountInWords(totals.total) && (
          <p className="text-[10px] italic text-slate-500">{kwanzaAmountInWords(totals.total)}</p>
        )}
        {!compact && draft.notes.trim() && <p className="mt-2 whitespace-pre-wrap text-slate-600">{draft.notes}</p>}
        <p className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
          {DRAFT_MARK} · Não comunicado à AGT
        </p>
      </footer>
    </article>
  );
}

export function DocumentPreviewCard({ draft, totals, onOpen }: Props & { onOpen: () => void }) {
  return (
    <section aria-labelledby="preview-title" className="glass glass-specular flex flex-col gap-3 rounded-glass p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="preview-title" className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-ink-muted">
          <FileText aria-hidden className="size-4 text-primary" />
          Pré-visualização do documento
        </h2>
        <button type="button" onClick={onOpen} className="focus-ring glass-subtle rounded-full px-2.5 py-0.5 text-[10px] font-bold text-ink-muted hover:bg-white/80">
          A4 · abrir
        </button>
      </div>
      <A4Document draft={draft} totals={totals} compact />
      <p className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-ink-subtle">
        <ShieldAlert aria-hidden className="size-3.5 text-warning" />
        Sem número, assinatura ou código AGT até à emissão e validação reais.
      </p>
    </section>
  );
}

export function DocumentPreviewModal({ open, onClose, draft, totals }: Props & { open: boolean; onClose: () => void }) {
  return (
    <GlassModal
      open={open}
      onClose={onClose}
      size="lg"
      title="Pré-visualização A4"
      description="Gerada a partir dos dados do formulário. O PDF definitivo será produzido no servidor após a emissão (Fase 5)."
      footer={
        <>
          <GlassButton onClick={onClose}>Fechar</GlassButton>
          <GlassButton variant="dark" onClick={() => window.print()}>
            <Printer aria-hidden className="size-4" />
            Imprimir rascunho
          </GlassButton>
        </>
      }
    >
      <div className="mx-auto max-w-[640px]">
        <A4Document draft={draft} totals={totals} />
      </div>
    </GlassModal>
  );
}
