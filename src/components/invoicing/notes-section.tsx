"use client";

import { NotebookPen, Wallet } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { Field, GlassTextarea } from "@/components/ui/field";

const MAX_NOTES = 1000;

export function NotesSection({ notes, onNotes }: { notes: string; onNotes: (v: string) => void }) {
  return (
    <GlassCard aria-labelledby="notes-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="notes-title"
        tone="violet"
        icon={<NotebookPen className="size-5" />}
        title="Observações"
        description="Texto visível no documento impresso"
      />
      <Field label="Observações ao cliente" hint={`${notes.length}/${MAX_NOTES} caracteres`}>
        {(p) => (
          <GlassTextarea
            id={p.id}
            aria-describedby={p.describedBy}
            value={notes}
            maxLength={MAX_NOTES}
            onChange={(e) => onNotes(e.target.value)}
            placeholder="Ex.: referência de pagamento, condições de entrega…"
            rows={3}
          />
        )}
      </Field>
      {/* Retenções: tipos existem na API AGT (withholdingTaxList), mas taxas e regras legais não estão confirmadas. */}
      <div className="glass-subtle flex items-center justify-between gap-4 rounded-control bg-white/40 p-3.5">
        <div className="flex items-center gap-3">
          <div aria-hidden className="flex size-8 items-center justify-center rounded-xl bg-slate-200/60 text-ink-muted">
            <Wallet className="size-4" />
          </div>
          <div className="flex flex-col">
            <span id="withholding-label" className="text-xs font-bold text-ink">Retenção na fonte</span>
            <span className="text-[11px] text-ink-subtle">Indisponível até as regras legais serem confirmadas.</span>
          </div>
        </div>
        <span
          role="switch"
          aria-checked="false"
          aria-disabled="true"
          aria-labelledby="withholding-label"
          className="relative inline-flex h-6 w-11 shrink-0 cursor-not-allowed rounded-full bg-slate-200/80 opacity-60"
        >
          <span aria-hidden className="absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm" />
        </span>
      </div>
    </GlassCard>
  );
}
