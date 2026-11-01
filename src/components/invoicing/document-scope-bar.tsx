"use client";

import { useRef, type KeyboardEvent } from "react";
import { Hash, Layers, ShieldAlert, FileText } from "lucide-react";
import { cn } from "@/lib/cn";
import { AgtStatusBadge } from "./agt-status-badge";
import { DOCUMENT_TYPES, getDocumentType, isSelectableInEditor, type DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import type { AgtEnvironment } from "@/modules/agt/config/environments";

/** Rótulo fiel ao ambiente configurado no servidor. */
const AGT_ENV_LABEL: Record<AgtEnvironment, { text: string; tone: string }> = {
  disabled: { text: "Comunicação à AGT não configurada", tone: "text-warning-ink" },
  mock: { text: "Simulação local (sem comunicação à AGT)", tone: "text-warning-ink" },
  homologation: { text: "Ambiente de testes AGT (homologação)", tone: "text-blue-700" },
  production: { text: "Produção AGT", tone: "text-success-ink" },
};

export function DocumentScopeBar({
  title,
  documentType,
  onDocumentType,
  series,
  agtEnvironment,
  error,
  lockedReason,
}: {
  title: string;
  documentType: DocumentTypeCode;
  onDocumentType: (t: DocumentTypeCode) => void;
  /** Série em que o documento vai ser numerado (ex.: "PP 2026"). */
  series: string;
  agtEnvironment: AgtEnvironment;
  error?: string;
  /** O tipo já não muda (ex.: nota ligada a uma factura); o texto diz porquê. */
  lockedReason?: string;
}) {
  const nonFiscal = Boolean(getDocumentType(documentType).nonFiscal);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = (code: DocumentTypeCode) => (lockedReason ? code === documentType : isSelectableInEditor(getDocumentType(code)) || code === documentType);
  const why = (code: DocumentTypeCode) => {
    const t = getDocumentType(code);
    return lockedReason ?? (t.available ? t.fromOrigin : t.unavailableReason);
  };
  const available = DOCUMENT_TYPES.filter((t) => enabled(t.code));

  // Modelo de teclado de radiogroup: setas movem e seleccionam; um único tab stop.
  function onRadioKey(e: KeyboardEvent<HTMLButtonElement>) {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const i = available.findIndex((t) => t.code === documentType);
    const next = available[(i + delta + available.length) % available.length];
    onDocumentType(next.code);
    radios.current[DOCUMENT_TYPES.indexOf(next)]?.focus();
  }

  const env = AGT_ENV_LABEL[agtEnvironment];
  return (
    <section aria-label="Tipo de documento e série" className="glass glass-specular flex flex-col gap-4 rounded-glass p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span aria-hidden className="size-2.5 rounded-full bg-primary ring-4 ring-blue-500/20" />
          <h1 className="text-xs font-extrabold uppercase tracking-wider text-ink">{title}</h1>
          <AgtStatusBadge state="draft" />
        </div>
        {/* Estado real da configuração do servidor — nunca "comunicação activa" sem integração. */}
        <span
          className={cn("glass-subtle inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold", env.tone)}
        >
          <ShieldAlert aria-hidden className="size-3.5" />
          {env.text}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/60 pt-4">
        <div
          role="radiogroup"
          aria-label="Tipo de documento"
          className="glass-subtle flex max-w-full flex-wrap items-center gap-1 rounded-control p-1"
        >
          {DOCUMENT_TYPES.map((t, idx) => {
            const active = t.code === documentType;
            const on = enabled(t.code);
            return (
              <button
                key={t.code}
                ref={(el) => {
                  radios.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={active}
                aria-disabled={!on || undefined}
                aria-describedby={on ? undefined : `doctype-why-${t.code}`}
                title={on ? undefined : why(t.code)}
                tabIndex={active ? 0 : -1}
                onKeyDown={onRadioKey}
                onClick={() => on && !active && onDocumentType(t.code)}
                className={cn(
                  "focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3.5 py-2 font-display text-xs transition-all",
                  active
                    ? "bg-slate-900 font-bold text-white shadow-md shadow-slate-900/20"
                    : "font-semibold text-ink-muted hover:bg-white/60 hover:text-ink",
                  !on && "cursor-not-allowed opacity-45 hover:bg-transparent",
                )}
              >
                {active && <FileText aria-hidden className="size-3.5" />}
                {t.shortLabel}
                {!on && (
                  <span id={`doctype-why-${t.code}`} className="sr-only">
                    Indisponível: {why(t.code)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="glass-subtle flex items-center gap-2.5 rounded-control px-3.5 py-1.5">
            <Layers aria-hidden className="size-4 text-primary" />
            <span className="flex flex-col">
              <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-ink-faint">Série</span>
              <span className="tabular text-xs font-bold leading-tight text-ink">{series}</span>
              {!nonFiscal && <span className="text-[10px] leading-tight text-warning-ink">Por comunicar à AGT</span>}
            </span>
          </div>
          <div className="flex items-center gap-2.5 rounded-control border border-blue-500/30 bg-gradient-to-r from-blue-500/15 via-indigo-500/10 to-transparent px-3.5 py-1.5">
            <Hash aria-hidden className="size-4 text-blue-700" />
            <span className="flex flex-col">
              <span className="text-[10px] font-bold uppercase leading-tight tracking-wider text-blue-900">Número</span>
              <span className="text-xs font-bold leading-tight text-blue-950">Atribuído na emissão</span>
            </span>
          </div>
        </div>
      </div>
      <p className="-mt-2 text-[11px] text-ink-faint">
        {lockedReason ?? "A nota de crédito, a nota de débito e o recibo fazem-se a partir de um documento já emitido."}
      </p>
      {error && (
        <p role="alert" className="text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </section>
  );
}
