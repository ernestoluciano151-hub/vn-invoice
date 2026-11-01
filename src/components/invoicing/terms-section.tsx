"use client";

import { CalendarDays } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { Field, GlassInput, GlassSelect } from "@/components/ui/field";
import {
  PAYMENT_METHODS,
  PAYMENT_TERMS,
  type PaymentMethodId,
  type PaymentTermId,
} from "@/modules/invoicing/config/commercial-terms";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";
import { getDocumentType } from "@/modules/invoicing/config/document-types";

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
  // Pró-forma: o prazo é a validade da proposta, não um vencimento.
  const validity = Boolean(getDocumentType(draft.documentType).hasValidity);
  // A nota de crédito não se paga: só tem data.
  const dateOnly = draft.documentType === "credit_note";
  return (
    <GlassCard aria-labelledby="terms-title" className="flex flex-col gap-4">
      <SectionHeader
        titleId="terms-title"
        tone="indigo"
        icon={<CalendarDays className="size-5" />}
        title="Datas e pagamento"
        description={dateOnly ? "Data da nota de crédito" : validity ? "Data, validade da proposta e meio de pagamento" : "Data, vencimento e meio de pagamento"}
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
        {!dateOnly && (
          <>
            <Field label={validity ? "Validade" : "Prazo de pagamento"}>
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
            <Field label={validity ? "Válido até" : "Vencimento"} error={errors.dueDate} hint={custom ? undefined : validity ? "Calculada pela validade." : "Calculado pelo prazo."}>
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
          </>
        )}
      </div>
      <p className="glass-subtle rounded-control p-3 text-xs text-ink-muted">
        Moeda: <strong className="tabular font-bold text-ink">Kwanza (Kz)</strong>. Os documentos são sempre emitidos em kwanzas.
      </p>
    </GlassCard>
  );
}
