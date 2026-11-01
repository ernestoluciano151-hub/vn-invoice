"use client";

import Link from "next/link";
import { CalendarRange, FileSymlink, HandCoins } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { Field, GlassInput, GlassTextarea } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { formatMoney } from "@/modules/invoicing/domain/money";
import type { BillingPeriod, DocumentOrigin, InvoiceDraft } from "@/modules/invoicing/domain/draft";
import type { StoredDocument } from "@/modules/documents/stored";

const MENTIONS: { value: "rectificação" | "anulação"; label: string; help: string }[] = [
  { value: "rectificação", label: "Rectificação", help: "Credita uma parte: uma devolução, um desconto, um preço errado." },
  { value: "anulação", label: "Anulação", help: "Credita tudo o que ainda falta creditar do documento." },
];

/** Nota de crédito ou de débito: o documento de origem, a menção e o motivo. */
export function OriginSection({
  draft,
  onOrigin,
  onMention,
  errors,
}: {
  draft: InvoiceDraft;
  onOrigin: (patch: Partial<DocumentOrigin>) => void;
  /** A menção muda também as linhas (a anulação traz tudo o que falta creditar). */
  onMention: (mention: "anulação" | "rectificação") => void;
  errors: { origin?: string; reason?: string };
}) {
  const origin = draft.origin!;
  const credit = draft.documentType === "credit_note";
  return (
    <GlassCard aria-labelledby="origin-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="origin-title"
        tone="violet"
        icon={<FileSymlink className="size-5" />}
        title="Documento de origem"
        description={credit ? "O que esta nota de crédito corrige" : "O documento a que esta nota de débito acrescenta valor"}
      />
      <p className="glass-subtle rounded-control bg-white/40 px-3.5 py-3 text-xs text-ink-muted">
        {getDocumentType(origin.type).label}{" "}
        <Link href={`/app/invoices/${origin.documentId}`} className="focus-ring tabular rounded font-bold text-primary hover:underline">
          {origin.number}
        </Link>{" "}
        de {formatDateIso(origin.issueDate)}
      </p>
      {errors.origin && (
        <p role="alert" className="text-[11px] font-semibold text-danger-ink">
          {errors.origin}
        </p>
      )}

      {credit && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-muted">Menção</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {MENTIONS.map((m) => (
              <label
                key={m.value}
                className={cn(
                  "glass-subtle flex cursor-pointer items-start gap-2.5 rounded-control p-3 text-xs transition-colors",
                  origin.mention === m.value ? "bg-white/80 ring-1 ring-blue-400/60" : "hover:bg-white/60",
                )}
              >
                <input
                  type="radio"
                  name="mention"
                  value={m.value}
                  checked={origin.mention === m.value}
                  onChange={() => onMention(m.value)}
                  className="mt-0.5 accent-blue-600"
                />
                <span>
                  <span className="block font-bold text-ink">{m.label}</span>
                  <span className="text-ink-subtle">{m.help}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <Field label="Motivo" error={errors.reason} hint="Aparece no documento e fica no histórico da factura.">
        {(p) => (
          <GlassTextarea
            id={p.id}
            aria-describedby={p.describedBy}
            aria-invalid={p.invalid || undefined}
            value={origin.reason}
            maxLength={200}
            placeholder={credit ? "Ex.: devolução de uma unidade com defeito" : "Ex.: portes de envio não incluídos na factura"}
            onChange={(e) => onOrigin({ reason: e.target.value })}
            className="min-h-16"
          />
        )}
      </Field>
    </GlassCard>
  );
}

/** Factura global: período que agrega. */
export function PeriodSection({ period, onPeriod, error }: { period: BillingPeriod; onPeriod: (p: BillingPeriod) => void; error?: string }) {
  return (
    <GlassCard aria-labelledby="period-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="period-title"
        tone="violet"
        icon={<CalendarRange className="size-5" />}
        title="Período"
        description="As operações que esta factura junta. Cada linha leva a data em que aconteceu."
      />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <Field label="De">
          {(p) => <GlassInput id={p.id} type="date" value={period.start} invalid={Boolean(error)} onChange={(e) => onPeriod({ ...period, start: e.target.value })} className="tabular" />}
        </Field>
        <Field label="Até">
          {(p) => <GlassInput id={p.id} type="date" value={period.end} invalid={Boolean(error)} onChange={(e) => onPeriod({ ...period, end: e.target.value })} className="tabular" />}
        </Field>
      </div>
      {error && (
        <p role="alert" className="text-[11px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </GlassCard>
  );
}

/** Factura final: adiantamentos do cliente que ficam ligados a ela. */
export function AdvancesSection({
  available,
  selected,
  onToggle,
  error,
}: {
  available: readonly StoredDocument[];
  selected: readonly string[];
  onToggle: (id: string, on: boolean) => void;
  error?: string;
}) {
  return (
    <GlassCard aria-labelledby="advances-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="advances-title"
        tone="violet"
        icon={<HandCoins className="size-5" />}
        title="Adiantamentos"
        description="Facturas de adiantamento deste cliente a ligar a esta factura"
      />
      <ul className="flex flex-col gap-2">
        {available.map((fa) => (
          <li key={fa.id}>
            <label className="glass-subtle flex cursor-pointer items-center justify-between gap-3 rounded-control px-3.5 py-2.5 text-xs hover:bg-white/60">
              <span className="flex items-center gap-2.5">
                <input type="checkbox" checked={selected.includes(fa.id)} onChange={(e) => onToggle(fa.id, e.target.checked)} className="accent-blue-600" />
                <span className="tabular font-bold text-ink">{fa.number}</span>
                <span className="text-ink-subtle">{formatDateIso(fa.draft.issueDate)}</span>
              </span>
              <span className="tabular font-semibold text-ink">{formatMoney(fa.totals?.total ?? "0")}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-[11px] leading-relaxed text-ink-subtle">
        A ligação fica nos dois documentos. O valor do adiantamento ainda não é descontado no total desta factura: a forma de o fazer está por confirmar com o contabilista.
      </p>
      {error && (
        <p role="alert" className="text-[11px] font-semibold text-danger-ink">
          {error}
        </p>
      )}
    </GlassCard>
  );
}
