"use client";

import { CalendarDays, Lock } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { Field, GlassInput, GlassSelect } from "@/components/ui/field";
import {
  PAYMENT_METHODS,
  PAYMENT_TERMS,
  type PaymentMethodId,
  type PaymentTermId,
} from "@/modules/invoicing/config/commercial-terms";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";

export function TermsSection({
  draft,
  onIssueDate,
  onTerm,
  onDueDate,
  onMethod,
  errors,
}: {
  draft: InvoiceDraft;
  onIssueDate: (v: string) => void;
  onTerm: (v: PaymentTermId) => void;
  onDueDate: (v: string) => void;
  onMethod: (v: PaymentMethodId) => void;
  errors: { issueDate?: string; dueDate?: string };
}) {
  const custom = draft.paymentTermId === "custom";
  return (
    <GlassCard aria-labelledby="terms-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="terms-title"
        tone="indigo"
        icon={<CalendarDays className="size-5" />}
        title="Datas e condições comerciais"
        description="Prazos, meio de pagamento e moeda do documento"
      />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Data de emissão" error={errors.issueDate}>
          {(p) => (
            <GlassInput
              id={p.id}
              aria-describedby={p.describedBy}
              invalid={p.invalid}
              type="date"
              value={draft.issueDate}
              onChange={(e) => onIssueDate(e.target.value)}
              className="tabular"
            />
          )}
        </Field>
        <Field label="Condições de pagamento">
          {(p) => (
            <GlassSelect id={p.id} value={draft.paymentTermId} onChange={(e) => onTerm(e.target.value as PaymentTermId)}>
              {PAYMENT_TERMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
        <Field label="Vencimento" error={errors.dueDate} hint={custom ? undefined : "Calculado pelas condições."}>
          {(p) => (
            <GlassInput
              id={p.id}
              aria-describedby={p.describedBy}
              invalid={p.invalid}
              type="date"
              value={draft.dueDate}
              readOnly={!custom}
              onChange={(e) => onDueDate(e.target.value)}
              className="tabular read-only:opacity-80"
            />
          )}
        </Field>
        <Field label="Meio de pagamento">
          {(p) => (
            <GlassSelect id={p.id} value={draft.paymentMethodId} onChange={(e) => onMethod(e.target.value as PaymentMethodId)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </GlassSelect>
          )}
        </Field>
      </div>
      <div className="glass-subtle flex flex-wrap items-center justify-between gap-2 rounded-control p-3 text-xs text-ink-muted">
        <span>
          Moeda: <strong className="tabular font-bold text-ink">AOA · Kwanza (Kz)</strong>
        </span>
        <span className="flex items-center gap-1 text-[11px] text-ink-subtle">
          <Lock aria-hidden className="size-3.5 text-success" />
          Outras moedas exigem regras de câmbio ainda não implementadas
        </span>
      </div>
    </GlassCard>
  );
}
