"use client";

import { useMemo, useReducer, useState } from "react";
import { History } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { DEMO_CATALOG, DEMO_CUSTOMERS, DEMO_SERIES } from "@/lib/demo/fixtures";
import type { Customer } from "@/modules/customers/types";
import { createInitialDraft, draftReducer } from "@/modules/invoicing/domain/draft";
import { calculateDocument } from "@/modules/invoicing/domain/calculate";
import { countErrors, toLineInput, validateDraft } from "@/modules/invoicing/domain/validate";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { CONFIGURED_TAX_RATES, FISCAL_REGIME_CONFIGURED } from "@/modules/invoicing/config/tax-rates";
import { DocumentScopeBar } from "./document-scope-bar";
import { CustomerSection } from "./customer-section";
import { TermsSection } from "./terms-section";
import { LinesSection } from "./lines-section";
import { NotesSection } from "./notes-section";
import { FinancialSummary } from "./financial-summary";
import { DocumentPreviewCard, DocumentPreviewModal } from "./document-preview";
import { useLocalDraft } from "./use-local-draft";
import { localId } from "@/lib/id";
import type { AgtEnvironment } from "@/modules/agt/config/environments";

const newKey = () => localId("line");

export function InvoiceEditor({ today, agtEnvironment }: { today: string; agtEnvironment: AgtEnvironment }) {
  const [draft, dispatch] = useReducer(draftReducer, undefined, () =>
    createInitialDraft(today, DEMO_SERIES[0].id, "line-1"),
  );
  const [customers, setCustomers] = useState<Customer[]>(DEMO_CUSTOMERS);
  const [showErrors, setShowErrors] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dismissedSavedAt, setDismissedSavedAt] = useState<string | null>(null);
  const toast = useToast();
  const { stored, save, clear } = useLocalDraft();

  const totals = useMemo(
    () => calculateDocument(draft.lines.map(toLineInput), CONFIGURED_TAX_RATES),
    [draft.lines],
  );
  const errors = useMemo(() => validateDraft(draft, CONFIGURED_TAX_RATES), [draft]);
  const errorCount = countErrors(errors);
  const shownErrors = showErrors ? errors : { lineErrors: {} };

  function handleIssue() {
    setShowErrors(true);
    if (errorCount > 0) {
      toast({ tone: "error", title: "Há campos por corrigir", description: "Reveja os campos assinalados a vermelho." });
      requestAnimationFrame(() => {
        // Primeiro campo inválido VISÍVEL (a tabela desktop e os cartões móveis coexistem no DOM).
        const visible = [...document.querySelectorAll<HTMLElement>('[aria-invalid="true"]')].find(
          (el) => el.getClientRects().length > 0,
        );
        visible?.focus();
      });
      return;
    }
    setConfirmOpen(true);
  }

  function handleSaveDraft() {
    const savedAt = save(draft);
    if (savedAt) {
      // O rascunho acabado de guardar não deve aparecer como "rascunho anterior a recuperar".
      setDismissedSavedAt(savedAt);
      toast({
        tone: "success",
        title: "Rascunho guardado neste navegador",
        description: "Armazenamento temporário: ainda não é guardado no servidor (Fase 3).",
      });
    } else {
      toast({ tone: "error", title: "Não foi possível guardar", description: "O armazenamento do navegador não está disponível." });
    }
  }

  const offerRestore = stored && stored.savedAt !== dismissedSavedAt;

  return (
    <div className="flex flex-col gap-5 pb-28 xl:pb-0">
      {offerRestore && (
        <div role="status" className="glass animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-glass px-4 py-3">
          <p className="flex items-center gap-2 text-xs text-ink-muted">
            <History aria-hidden className="size-4 text-primary" />
            Existe um rascunho guardado neste navegador em{" "}
            <time className="tabular font-semibold text-ink" dateTime={stored.savedAt}>
              {new Date(stored.savedAt).toLocaleString("pt-AO")}
            </time>
            .
          </p>
          <div className="flex gap-2">
            <GlassButton
              size="sm"
              onClick={() => {
                clear();
                setDismissedSavedAt(stored.savedAt);
              }}
            >
              Descartar
            </GlassButton>
            <GlassButton
              size="sm"
              variant="accent"
              onClick={() => {
                dispatch({ type: "replace", draft: stored.draft });
                if (stored.draft.customer && !customers.some((c) => c.id === stored.draft.customer?.id)) {
                  setCustomers((cs) => [...cs, stored.draft.customer as Customer]);
                }
                setDismissedSavedAt(stored.savedAt);
              }}
            >
              Recuperar
            </GlassButton>
          </div>
        </div>
      )}

      <DocumentScopeBar
        documentType={draft.documentType}
        onDocumentType={(documentType) => dispatch({ type: "set", patch: { documentType } })}
        seriesId={draft.seriesId}
        onSeries={(seriesId) => dispatch({ type: "set", patch: { seriesId } })}
        agtEnvironment={agtEnvironment}
        error={shownErrors.documentType}
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-7">
          <CustomerSection
            customer={draft.customer}
            customers={customers}
            onSelect={(customer) => dispatch({ type: "setCustomer", customer })}
            onSaveCustomer={(c) =>
              setCustomers((cs) => (cs.some((x) => x.id === c.id) ? cs.map((x) => (x.id === c.id ? c : x)) : [...cs, c]))
            }
            error={shownErrors.customer}
          />
          <TermsSection
            draft={draft}
            onIssueDate={(issueDate) => dispatch({ type: "setIssueDate", issueDate })}
            onTerm={(termId) => dispatch({ type: "setPaymentTerm", termId })}
            onDueDate={(dueDate) => dispatch({ type: "set", patch: { dueDate } })}
            onMethod={(paymentMethodId) => dispatch({ type: "set", patch: { paymentMethodId } })}
            errors={{ issueDate: shownErrors.issueDate, dueDate: shownErrors.dueDate }}
          />
          <LinesSection
            lines={draft.lines}
            results={totals.lines}
            lineErrors={errors.lineErrors}
            showErrors={showErrors}
            taxRates={CONFIGURED_TAX_RATES}
            fiscalConfigured={FISCAL_REGIME_CONFIGURED}
            catalog={DEMO_CATALOG}
            onUpdate={(key, patch) => dispatch({ type: "updateLine", key, patch })}
            onAdd={() => dispatch({ type: "addLine", key: newKey() })}
            onRemove={(key) => dispatch({ type: "removeLine", key })}
            onImport={(items) => dispatch({ type: "addCatalogItems", items: items.map((item) => ({ key: newKey(), item })) })}
            listError={shownErrors.lines}
          />
          <NotesSection notes={draft.notes} onNotes={(notes) => dispatch({ type: "set", patch: { notes } })} />
        </div>

        <div className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-24 xl:col-span-5">
          <FinancialSummary
            totals={totals}
            onIssue={handleIssue}
            onPreview={() => setPreviewOpen(true)}
            onSaveDraft={handleSaveDraft}
            issuing={false}
            errorCount={showErrors ? errorCount : 0}
          />
          <DocumentPreviewCard draft={draft} totals={totals} onOpen={() => setPreviewOpen(true)} />
        </div>
      </div>

      {/* Barra fixa em ecrãs pequenos: total sempre visível sem sobrepor o conteúdo (pb-28 acima). */}
      <div className="glass fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-glass px-4 py-3 xl:hidden">
        <a href="#financial-summary" className="focus-ring flex min-w-0 flex-col rounded-lg">
          <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">Total a pagar</span>
          <span className="tabular truncate font-display text-lg font-extrabold text-blue-900">{formatMoney(totals.total)}</span>
        </a>
        <GlassButton variant="accent" size="lg" onClick={handleIssue}>
          Emitir
        </GlassButton>
      </div>

      <DocumentPreviewModal open={previewOpen} onClose={() => setPreviewOpen(false)} draft={draft} totals={totals} />

      {/* Sem backend, a emissão não é simulada: diz-se a verdade. */}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          handleSaveDraft();
          setConfirmOpen(false);
        }}
        title="Validação concluída"
        confirmLabel="Guardar como rascunho"
        cancelLabel="Fechar"
        description={
          <>
            <p>O documento passou a validação do formulário.</p>
            <p className="mt-2">
              A <strong>emissão definitiva ainda não está disponível</strong>: exige numeração atribuída pelo servidor,
              autenticação e persistência (Fases 3–5) e, para documentos electrónicos, uma série atribuída pela AGT.
              Nenhum documento foi emitido nem comunicado.
            </p>
          </>
        }
      />
    </div>
  );
}
