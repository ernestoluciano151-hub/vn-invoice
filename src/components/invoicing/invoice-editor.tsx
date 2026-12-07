"use client";

import { useMemo, useReducer, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Send } from "lucide-react";
import { GlassButton, GlassLinkButton } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/modal";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { OpenIssuedDocument } from "@/components/documents/open-issued-document";
import { useHydrated } from "@/lib/use-hydrated";
import { localId } from "@/lib/id";
import type { Customer } from "@/modules/customers/types";
import type { CompanySettings } from "@/modules/company/types";
import { vatRegimeWarning } from "@/modules/company/domain/company-form";
import { createInitialDraft, draftReducer, lineTaxRateId, type InvoiceDraft } from "@/modules/invoicing/domain/draft";
import { calculateDocument } from "@/modules/invoicing/domain/calculate";
import { countErrors, mergeErrors, toLineInput, validateDraft, validateForAgt } from "@/modules/invoicing/domain/validate";
import { isAgtConvertibleType } from "@/modules/agt/mapping/document-types";
import { formatMoney, formatQuantity } from "@/modules/invoicing/domain/money";
import { documentTaxRates } from "@/modules/invoicing/config/document-tax-rates";
import { getDocumentType, isSelectableInEditor, type DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import { issueBlockers, issueDocument, newDocument, seriesFor, updateDraft } from "@/modules/documents/domain/lifecycle";
import { companyIssueErrors, companySnapshot } from "@/modules/documents/domain/snapshot";
import { creditLines, remainingToCredit, validateAdjustment } from "@/modules/documents/domain/adjustments";
import { afterIssue, availableAdvances, validateAdvances } from "@/modules/documents/domain/related";
import type { StoredDocument } from "@/modules/documents/stored";
import type { AgtEnvironment } from "@/modules/agt/config/environments";
import { useCustomerBook } from "@/components/customers/use-customer-book";
import { useItemCatalog } from "@/components/products/use-item-catalog";
import { useCompanySettings } from "@/components/settings/use-company-settings";
import { useDocuments } from "@/components/documents/use-documents";
import { DocumentScopeBar } from "./document-scope-bar";
import { CustomerSection } from "./customer-section";
import { TermsSection } from "./terms-section";
import { LinesSection } from "./lines-section";
import { NotesSection } from "./notes-section";
import { FinancialSummary } from "./financial-summary";
import { DocumentPreviewCard, DocumentPreviewModal } from "./document-preview";
import { printCopyLabels } from "@/modules/documents/domain/print-copies";
import { AdvancesSection, OriginSection, PeriodSection } from "./related-sections";
import { ReceiptEditor } from "@/components/payments/receipt-editor";

const newKey = () => localId("line");

const ISSUE_LABEL: Partial<Record<DocumentTypeCode, string>> = {
  proforma: "Emitir pró-forma",
  invoice_receipt: "Emitir factura-recibo",
  credit_note: "Emitir nota de crédito",
  debit_note: "Emitir nota de débito",
  advance_invoice: "Emitir adiantamento",
  global_invoice: "Emitir factura global",
};

function issueLabel(type: DocumentTypeCode): string {
  return ISSUE_LABEL[type] ?? "Emitir factura";
}

/** Rascunho novo com as preferências da empresa. */
function freshDraft(today: string, company: CompanySettings, type: DocumentTypeCode): InvoiceDraft {
  return createInitialDraft(today, "auto", newKey(), {
    documentType: type,
    paymentTermId: company.documents.paymentTermId,
    paymentMethodId: company.documents.paymentMethodId,
    notes: company.documents.notes ?? "",
    defaultTaxRateId: lineTaxRateId(company.defaultTaxRuleId),
  });
}

/**
 * Editor de documentos. Os dados vêm deste navegador (clientes, itens, empresa,
 * documentos), por isso o editor só abre depois de hidratar.
 */
export function InvoiceEditor({
  today,
  agtEnvironment,
  fiscalIssue = false,
  documentId,
  initialType = "invoice",
}: {
  today: string;
  agtEnvironment: AgtEnvironment;
  /** Emissão fiscal aberta para esta empresa (homologação da AGT); o servidor decide outra vez ao gravar. */
  fiscalIssue?: boolean;
  documentId?: string;
  initialType?: DocumentTypeCode;
}) {
  const hydrated = useHydrated();
  const { documents } = useDocuments();
  const { company } = useCompanySettings();

  if (!hydrated) return <LoadingState label="A abrir o documento…" />;

  if (documentId) {
    const doc = documents.find((d) => d.id === documentId);
    if (!doc) {
      return (
        <ErrorState
          title="Documento não encontrado"
          description="Pode ter sido apagado, ou foi criado noutro navegador."
          action={<GlassLinkButton href="/app/invoices">Ver documentos</GlassLinkButton>}
        />
      );
    }
    if (doc.type === "receipt") return <ReceiptEditor today={today} documentId={doc.id} />;
    if (doc.status !== "draft") return <OpenIssuedDocument documentId={doc.id} label="A abrir o documento emitido…" />;
    return <EditorBody key={doc.id} today={today} agtEnvironment={agtEnvironment} fiscalIssue={fiscalIssue} stored={doc} initialDraft={doc.draft} />;
  }

  const type = isSelectableInEditor(getDocumentType(initialType)) ? initialType : "invoice";
  return <EditorBody today={today} agtEnvironment={agtEnvironment} fiscalIssue={fiscalIssue} stored={null} initialDraft={freshDraft(today, company, type)} />;
}

type IssueDialog = { kind: "confirm" } | { kind: "blocked"; reasons: string[] } | null;

function EditorBody({
  today,
  agtEnvironment,
  fiscalIssue,
  stored,
  initialDraft,
}: {
  today: string;
  agtEnvironment: AgtEnvironment;
  fiscalIssue: boolean;
  stored: StoredDocument | null;
  initialDraft: InvoiceDraft;
}) {
  const [draft, dispatch] = useReducer(draftReducer, initialDraft);
  const [docId, setDocId] = useState<string | null>(stored?.id ?? null);
  const [showErrors, setShowErrors] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [dialog, setDialog] = useState<IssueDialog>(null);
  const [issuing, setIssuing] = useState(false);
  const toast = useToast();
  const router = useRouter();
  const { customers, upsert: saveCustomer } = useCustomerBook();
  const { items } = useItemCatalog();
  const { company } = useCompanySettings();
  const { documents, upsert, saveAll } = useDocuments();

  const type = getDocumentType(draft.documentType);
  const agtNumbered = fiscalIssue && isAgtConvertibleType(draft.documentType);
  const rates = useMemo(() => documentTaxRates(draft.issueDate, today), [draft.issueDate, today]);
  const totals = useMemo(() => calculateDocument(draft.lines.map(toLineInput), rates), [draft.lines, rates]);
  const errors = useMemo(
    () =>
      mergeErrors(
        mergeErrors(mergeErrors(validateDraft(draft, rates), validateAdjustment(draft, documents, docId)), validateAdvances(draft, documents, docId)),
        fiscalIssue ? validateForAgt(draft) : {},
      ),
    [draft, rates, documents, docId, fiscalIssue],
  );
  const originDoc = draft.origin ? documents.find((d) => d.id === draft.origin!.documentId) : undefined;
  const isCredit = draft.documentType === "credit_note";
  // Quanto falta creditar em cada linha da nota (sem contar esta nota).
  const lineHints = useMemo(() => {
    if (!isCredit || !originDoc) return undefined;
    const left = remainingToCredit(originDoc, documents, docId ?? undefined);
    return Object.fromEntries(
      draft.lines.flatMap((l) => {
        const r = l.originLineKey ? left.get(l.originLineKey) : undefined;
        return r ? [[l.key, `Facturado ${formatQuantity(r.originalQuantity)} · falta creditar ${formatMoney(r.base)} sem IVA`]] : [];
      }),
    );
  }, [isCredit, originDoc, documents, docId, draft.lines]);
  const advances = useMemo(
    () => (draft.documentType === "invoice" ? availableAdvances(draft, documents, docId) : []),
    [draft, documents, docId],
  );
  const errorCount = countErrors(errors);
  const shownErrors = showErrors ? errors : { lineErrors: {} };
  const snapshot = useMemo(() => companySnapshot(company), [company]);
  const charged = draft.lines.some((l) => rates.find((r) => r.id === l.taxRateId)?.kind === "standard");
  const regimeWarning = vatRegimeWarning(company.vatRegime, charged ? "subject" : undefined);
  const paper = { type: draft.documentType, number: null, state: "draft" as const, company: snapshot, draft, totals, rates };

  function selectCustomer(c: Customer | null) {
    dispatch({ type: "setCustomer", customer: c });
    // Preferências próprias do cliente (configuradas na ficha dele) substituem as da empresa.
    const b = c?.billing;
    if (!b || b.useAccountDefaults !== false) return;
    if (b.paymentTermId) dispatch({ type: "setPaymentTerm", termId: b.paymentTermId });
    if (b.paymentMethodId) dispatch({ type: "set", patch: { paymentMethodId: b.paymentMethodId } });
    if (b.notes) dispatch({ type: "set", patch: { notes: b.notes } });
  }

  /** Grava o rascunho; devolve o documento guardado ou null. */
  async function persistDraft(): Promise<StoredDocument | null> {
    const now = new Date().toISOString();
    const existing = docId ? documents.find((d) => d.id === docId) : undefined;
    let next: StoredDocument;
    if (existing) {
      const r = updateDraft(existing, draft, now);
      if (!r.ok) {
        toast({ tone: "error", title: "Não foi possível guardar", description: r.reasons[0] });
        return null;
      }
      next = r.value;
    } else {
      next = newDocument(localId("doc"), draft, now);
    }
    const saved = await upsert(next);
    if (!saved.ok) {
      toast({ tone: "error", title: "Não foi possível guardar", description: saved.error });
      return null;
    }
    if (!docId) {
      setDocId(next.id);
      // O endereço passa a ser o do rascunho, sem recarregar o editor.
      window.history.replaceState(null, "", `/app/invoices/${next.id}/edit`);
    }
    return next;
  }

  async function handleSaveDraft() {
    if (await persistDraft()) toast({ tone: "success", title: "Rascunho guardado", description: "Encontra-o na lista de documentos." });
  }

  function focusFirstError() {
    requestAnimationFrame(() => {
      // Primeiro campo inválido VISÍVEL (a tabela e os cartões móveis coexistem no DOM).
      const visible = [...document.querySelectorAll<HTMLElement>('[aria-invalid="true"]')].find((el) => el.getClientRects().length > 0);
      visible?.focus();
    });
  }

  function handleIssue() {
    setShowErrors(true);
    if (errorCount > 0) {
      toast({ tone: "error", title: "Há campos por corrigir", description: "Reveja os campos assinalados a vermelho." });
      focusFirstError();
      return;
    }
    const probe = { ...newDocument(docId ?? "probe", draft, new Date().toISOString()) };
    const reasons = issueBlockers(probe, { all: documents, today, companyErrors: companyIssueErrors(company), fiscalIssue });
    setDialog(reasons.length ? { kind: "blocked", reasons } : { kind: "confirm" });
  }

  async function confirmIssue() {
    setIssuing(true);
    const saved = await persistDraft();
    if (!saved) {
      setIssuing(false);
      return;
    }
    const now = new Date().toISOString();
    const r = issueDocument(saved, {
      all: documents,
      today,
      now,
      companyErrors: companyIssueErrors(company),
      company: snapshot,
      totals,
      fiscalIssue,
    });
    if (!r.ok) {
      setIssuing(false);
      setDialog({ kind: "blocked", reasons: r.reasons });
      return;
    }
    // Grava o documento e o que muda nos relacionados (origem da nota, adiantamentos).
    const issued = await saveAll(afterIssue(r.value, documents, now));
    if (!issued.ok) {
      setIssuing(false);
      setDialog(null);
      toast({ tone: "error", title: "Não foi possível emitir", description: issued.error });
      return;
    }
    // O número final é o que o servidor atribuiu.
    const number = issued.value.find((d) => d.id === r.value.id)?.number ?? r.value.number;
    toast({ tone: "success", title: `${type.shortLabel} ${number} emitida` });
    // Substitui o endereço do editor (o mesmo que OpenIssuedDocument faz quando a cópia local já mostra «emitido»).
    router.replace(`/app/invoices/${r.value.id}`);
  }

  const companyIncomplete = dialog?.kind === "blocked" && dialog.reasons.some((r) => r.includes("dados da empresa"));

  return (
    <div className="flex flex-col gap-5 pb-28 xl:pb-0">
      <Link href="/app/invoices" className="focus-ring inline-flex w-fit items-center gap-1.5 rounded-lg text-xs font-semibold text-ink-muted hover:text-ink">
        <ArrowLeft aria-hidden className="size-3.5" />
        Documentos
      </Link>

      <DocumentScopeBar
        title={docId ? "Rascunho" : "Novo documento"}
        documentType={draft.documentType}
        onDocumentType={(documentType) => dispatch({ type: "setDocumentType", documentType })}
        series={agtNumbered ? "Série da AGT (número dado na emissão)" : seriesFor(draft.documentType, draft.issueDate)}
        agtEnvironment={agtEnvironment}
        error={shownErrors.documentType}
        lockedReason={draft.origin ? `Esta ${type.shortLabel.toLowerCase()} está ligada à ${draft.origin.number}, por isso o tipo não muda.` : undefined}
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-7">
          {draft.origin && (
            <OriginSection
              draft={draft}
              onOrigin={(patch) => dispatch({ type: "set", patch: { origin: { ...draft.origin!, ...patch } } })}
              onMention={(mention) => {
                dispatch({ type: "set", patch: { origin: { ...draft.origin!, mention } } });
                // A anulação credita tudo o que falta: as linhas voltam às da origem.
                if (mention === "anulação" && originDoc) {
                  dispatch({ type: "replace", draft: { ...draft, origin: { ...draft.origin!, mention }, lines: creditLines(originDoc, documents, docId ?? undefined, newKey) } });
                }
              }}
              errors={{ origin: errors.origin, reason: shownErrors.reason }}
            />
          )}
          <CustomerSection
            customer={draft.customer}
            customers={customers}
            onSelect={selectCustomer}
            onSaveCustomer={async (c) => {
              const saved = await saveCustomer(c);
              toast(
                saved.ok
                  ? { tone: "success", title: "Cliente guardado", description: c.name }
                  : { tone: "error", title: "Não foi possível guardar", description: saved.error },
              );
              return saved.ok;
            }}
            error={shownErrors.customer}
            locked={Boolean(draft.origin)}
          />
          {draft.period && (
            <PeriodSection period={draft.period} onPeriod={(period) => dispatch({ type: "set", patch: { period } })} error={shownErrors.period} />
          )}
          {(advances.length > 0 || (draft.advanceIds?.length ?? 0) > 0) && (
            <AdvancesSection
              available={advances}
              selected={draft.advanceIds ?? []}
              onToggle={(id, on) => {
                const current = draft.advanceIds ?? [];
                dispatch({ type: "set", patch: { advanceIds: on ? [...current, id] : current.filter((x) => x !== id) } });
              }}
              error={shownErrors.advances}
            />
          )}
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
            taxRates={rates}
            warning={regimeWarning}
            catalog={items}
            onUpdate={(key, patch) => dispatch({ type: "updateLine", key, patch })}
            onAdd={() => dispatch({ type: "addLine", key: newKey(), taxRateId: lineTaxRateId(company.defaultTaxRuleId) })}
            onRemove={(key) => dispatch({ type: "removeLine", key })}
            onImport={(picked) => dispatch({ type: "addCatalogItems", items: picked.map((item) => ({ key: newKey(), item })) })}
            listError={shownErrors.lines}
            locked={isCredit}
            lineHints={lineHints}
            operationDates={draft.documentType === "global_invoice"}
          />
          <NotesSection notes={draft.notes} onNotes={(notes) => dispatch({ type: "set", patch: { notes } })} />
        </div>

        <div className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-24 xl:col-span-5">
          <FinancialSummary
            totals={totals}
            onIssue={handleIssue}
            onPreview={() => setPreviewOpen(true)}
            onSaveDraft={handleSaveDraft}
            issuing={issuing}
            errorCount={showErrors ? errorCount : 0}
            issueLabel={issueLabel(draft.documentType)}
            totalLabel={isCredit ? "Total a creditar" : undefined}
          />
          <DocumentPreviewCard data={paper} onOpen={() => setPreviewOpen(true)} />
        </div>
      </div>

      {/* Barra fixa em ecrãs pequenos: total sempre visível sem sobrepor o conteúdo (pb-28 acima). */}
      <div className="glass fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-glass px-4 py-3 xl:hidden">
        <a href="#financial-summary" className="focus-ring flex min-w-0 flex-col rounded-lg">
          <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">Total</span>
          <span className="tabular truncate font-display text-lg font-extrabold text-blue-900">{formatMoney(totals.total)}</span>
        </a>
        <GlassButton variant="accent" size="lg" onClick={handleIssue}>
          Emitir
        </GlassButton>
      </div>

      <DocumentPreviewModal open={previewOpen} onClose={() => setPreviewOpen(false)} data={paper} copies={printCopyLabels(company.documents.copies, draft.customer?.billing)} />

      <GlassModal
        open={dialog?.kind === "confirm"}
        onClose={() => setDialog(null)}
        size="sm"
        title={`${issueLabel(draft.documentType)}?`}
        footer={
          <>
            <GlassButton onClick={() => setDialog(null)}>Rever</GlassButton>
            <GlassButton variant="accent" onClick={confirmIssue} loading={issuing}>
              <Send aria-hidden className="size-4" />
              Emitir
            </GlassButton>
          </>
        }
      >
        <dl className="glass-subtle grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-control p-3 text-xs">
          <dt className="text-ink-subtle">Documento</dt>
          <dd className="font-bold text-ink">
            {type.label} {seriesFor(draft.documentType, draft.issueDate)}
          </dd>
          <dt className="text-ink-subtle">Cliente</dt>
          <dd className="font-bold text-ink">{draft.customer?.name}</dd>
          <dt className="text-ink-subtle">Total</dt>
          <dd className="tabular font-bold text-ink">{formatMoney(totals.total)}</dd>
        </dl>
        <p className="mt-3 text-xs leading-relaxed text-ink-muted">
          Depois de emitida recebe o número seguinte da série e já não pode ser alterada. Se for preciso, pode anulá-la indicando o motivo.
        </p>
      </GlassModal>

      <GlassModal
        open={dialog?.kind === "blocked"}
        onClose={() => setDialog(null)}
        size="sm"
        title="Ainda não é possível emitir"
        footer={
          <>
            <GlassButton onClick={() => setDialog(null)}>Fechar</GlassButton>
            {companyIncomplete ? (
              <GlassButton
                variant="accent"
                onClick={async () => {
                  if (!(await persistDraft())) return;
                  setDialog(null);
                  router.push("/app/settings");
                }}
              >
                Guardar e ir às configurações
              </GlassButton>
            ) : (
              <GlassButton
                variant="accent"
                onClick={() => {
                  setDialog(null);
                  handleSaveDraft();
                }}
              >
                Guardar rascunho
              </GlassButton>
            )}
          </>
        }
      >
        <ul className="flex flex-col gap-2">
          {dialog?.kind === "blocked" &&
            dialog.reasons.map((r) => (
              <li key={r} className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted">
                <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning-ink" />
                {r}
              </li>
            ))}
        </ul>
        {companyIncomplete && <p className="mt-3 text-[11px] text-ink-subtle">O rascunho fica guardado e encontra-o depois na lista de documentos.</p>}
      </GlassModal>
    </div>
  );
}
