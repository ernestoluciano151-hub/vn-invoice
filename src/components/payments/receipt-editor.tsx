"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Banknote, Save, Send, Wallet } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton, GlassLinkButton } from "@/components/ui/button";
import { Field, GlassInput, GlassSelect, GlassTextarea } from "@/components/ui/field";
import { GlassModal } from "@/components/ui/modal";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/layout/page-header";
import { useHydrated } from "@/lib/use-hydrated";
import { localId } from "@/lib/id";
import { cn } from "@/lib/cn";
import { Money, ZERO, formatMoney, parseDecimalInput } from "@/modules/invoicing/domain/money";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { PAYMENT_MECHANISMS, type PaymentMechanismCode } from "@/modules/invoicing/config/payment-mechanisms";
import { issueBlockers, issueDocument } from "@/modules/documents/domain/lifecycle";
import { hasReceiptErrors, newReceipt, receiptTotals, updateReceipt, validateReceipt, type ReceiptErrors } from "@/modules/documents/domain/receipts";
import { openDocumentsFor } from "@/modules/documents/domain/settlement";
import { afterIssue } from "@/modules/documents/domain/related";
import { companyIssueErrors, companySnapshot } from "@/modules/documents/domain/snapshot";
import type { Customer } from "@/modules/customers/types";
import type { StoredDocument } from "@/modules/documents/stored";
import { OpenIssuedDocument } from "@/components/documents/open-issued-document";
import { useDocuments } from "@/components/documents/use-documents";
import { useCompanySettings } from "@/components/settings/use-company-settings";

/**
 * Registo de um pagamento: um recibo que paga, total ou em parte, um ou vários
 * documentos em aberto do mesmo cliente. Abre a partir da factura (já com ela
 * escolhida), de Pagamentos, ou de um rascunho de recibo.
 */
export function ReceiptEditor({ today, documentId, forDocumentId }: { today: string; documentId?: string; forDocumentId?: string }) {
  const hydrated = useHydrated();
  const { documents } = useDocuments();
  if (!hydrated) return <LoadingState label="A abrir o recibo…" />;

  if (documentId) {
    const doc = documents.find((d) => d.id === documentId);
    if (!doc || doc.type !== "receipt") {
      return <ErrorState title="Recibo não encontrado" description="Pode ter sido apagado, ou foi criado noutro navegador." action={<GlassLinkButton href="/app/payments">Ver pagamentos</GlassLinkButton>} />;
    }
    if (doc.status !== "draft") return <OpenIssuedDocument documentId={doc.id} label="A abrir o recibo emitido…" />;
    return <ReceiptForm key={doc.id} today={today} stored={doc} initialCustomer={doc.draft.customer} preselect={[]} />;
  }
  const origin = forDocumentId ? documents.find((d) => d.id === forDocumentId) : undefined;
  return <ReceiptForm today={today} stored={null} initialCustomer={origin?.draft.customer ?? null} preselect={origin ? [origin.id] : []} />;
}

type IssueDialog = { kind: "confirm" } | { kind: "blocked"; reasons: string[] } | null;

function ReceiptForm({
  today,
  stored,
  initialCustomer,
  preselect,
}: {
  today: string;
  stored: StoredDocument | null;
  initialCustomer: Customer | null;
  preselect: string[];
}) {
  const { documents, upsert, saveAll } = useDocuments();
  const { company } = useCompanySettings();
  const toast = useToast();
  const router = useRouter();

  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [issueDate, setIssueDate] = useState(stored?.draft.issueDate ?? today);
  const [mechanism, setMechanism] = useState<PaymentMechanismCode>(stored?.payment?.mechanism ?? "TB");
  const [notes, setNotes] = useState(stored?.draft.notes ?? "");
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((stored?.payment?.allocations ?? []).map((a) => [a.documentId, new Money(a.amount).toFixed(2).replace(".", ",")])),
  );
  const [docId, setDocId] = useState<string | null>(stored?.id ?? null);
  const [showErrors, setShowErrors] = useState(false);
  const [dialog, setDialog] = useState<IssueDialog>(null);

  // Clientes com alguma coisa em aberto (mais o do rascunho, se já não tiver).
  const customers = useMemo(() => {
    const seen = new Map<string, Customer>();
    for (const d of documents) {
      const c = d.draft.customer;
      if (c && !seen.has(c.id) && openDocumentsFor(c, documents).length) seen.set(c.id, c);
    }
    if (customer && !seen.has(customer.id)) seen.set(customer.id, customer);
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, "pt"));
  }, [documents, customer]);

  const open = useMemo(() => (customer ? openDocumentsFor(customer, documents) : []), [customer, documents]);

  // Pré-escolha: o documento de onde se veio fica com o valor em aberto.
  const [prefilled, setPrefilled] = useState(false);
  if (!prefilled && preselect.length && open.length) {
    setPrefilled(true);
    setAmounts((prev) => {
      const next = { ...prev };
      for (const o of open) if (preselect.includes(o.doc.id) && !next[o.doc.id]) next[o.doc.id] = new Money(o.settlement.open).toFixed(2).replace(".", ",");
      return next;
    });
  }

  const parsed = Object.fromEntries(Object.entries(amounts).map(([id, text]) => [id, text.trim() ? parseDecimalInput(text) : "0"]));
  const invalidInputs = Object.entries(parsed).filter(([, v]) => v === null).map(([id]) => id);

  function buildDoc(now: string): StoredDocument | null {
    if (!customer) return null;
    const allocations = open
      .filter((o) => parsed[o.doc.id] && !new Money(parsed[o.doc.id]!).isZero())
      .map((o) => ({ documentId: o.doc.id, number: o.doc.number ?? "", amount: new Money(parsed[o.doc.id]!).toFixed(2) }));
    const input = { customer, issueDate, notes, payment: { mechanism, allocations } };
    const existing = docId ? documents.find((d) => d.id === docId) : undefined;
    if (existing) {
      const r = updateReceipt(existing, input, now);
      return r.ok ? r.value : null;
    }
    return newReceipt(localId("doc"), input, now);
  }

  const preview = buildDoc(new Date(0).toISOString());
  const errors: ReceiptErrors = preview ? validateReceipt(preview, documents, today) : { form: ["Escolha o cliente."], allocations: {} };
  for (const id of invalidInputs) errors.allocations[id] = "Valor inválido.";
  const total = (preview?.payment?.allocations ?? []).reduce((s, a) => s.plus(a.amount), ZERO);

  async function persist(): Promise<StoredDocument | null> {
    const next = buildDoc(new Date().toISOString());
    const saved = next ? await upsert(next) : null;
    if (!next || !saved?.ok) {
      toast({ tone: "error", title: "Não foi possível guardar", description: saved && !saved.ok ? saved.error : "Escolha o cliente." });
      return null;
    }
    if (!docId) {
      setDocId(next.id);
      window.history.replaceState(null, "", `/app/invoices/${next.id}/edit`);
    }
    return next;
  }

  async function save() {
    if (!customer) {
      setShowErrors(true);
      return;
    }
    if (await persist()) toast({ tone: "success", title: "Rascunho de recibo guardado", description: "Encontra-o em Pagamentos e na lista de documentos." });
  }

  function issue() {
    setShowErrors(true);
    if (!preview || hasReceiptErrors(errors)) {
      toast({ tone: "error", title: "Há valores por corrigir", description: "Reveja os campos assinalados a vermelho." });
      return;
    }
    const reasons = issueBlockers(preview, { all: documents, today, companyErrors: companyIssueErrors(company) });
    setDialog(reasons.length ? { kind: "blocked", reasons } : { kind: "confirm" });
  }

  async function confirmIssue() {
    const saved = await persist();
    if (!saved) return;
    const now = new Date().toISOString();
    const r = issueDocument(saved, { all: documents, today, now, companyErrors: companyIssueErrors(company), company: companySnapshot(company), totals: receiptTotals(saved.payment) });
    if (!r.ok) return setDialog({ kind: "blocked", reasons: r.reasons });
    const issued = await saveAll(afterIssue(r.value, documents, now));
    if (!issued.ok) {
      setDialog(null);
      toast({ tone: "error", title: "Não foi possível emitir", description: issued.error });
      return;
    }
    // O número final é o que o servidor atribuiu.
    const number = issued.value.find((d) => d.id === r.value.id)?.number ?? r.value.number;
    toast({ tone: "success", title: `Recibo ${number} emitido` });
    // Substitui o endereço do editor (o mesmo que OpenIssuedDocument faz quando a cópia local já mostra «emitido»).
    router.replace(`/app/invoices/${r.value.id}`);
  }

  const setAmount = (id: string, text: string) => setAmounts((prev) => ({ ...prev, [id]: text }));
  const shown = showErrors ? errors : { form: [], allocations: {} as Record<string, string> };

  return (
    <div className="flex flex-col gap-5">
      <Link href="/app/payments" className="focus-ring inline-flex w-fit items-center gap-1.5 rounded-lg text-xs font-semibold text-ink-muted hover:text-ink">
        <ArrowLeft aria-hidden className="size-3.5" />
        Pagamentos
      </Link>
      <PageHeader title={docId ? "Recibo (rascunho)" : "Registar pagamento"} description="Um recibo pode pagar várias facturas do mesmo cliente, no todo ou em parte." />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-8">
          <GlassCard aria-labelledby="receipt-data" className="flex flex-col gap-4">
            <SectionHeader titleId="receipt-data" icon={<Wallet className="size-5" />} title="Pagamento" description="Quem pagou, quando e como" />
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <Field label="Cliente" error={showErrors && !customer ? "Escolha o cliente." : undefined}>
                {(p) => (
                  <GlassSelect
                    id={p.id}
                    aria-describedby={p.describedBy}
                    invalid={p.invalid}
                    value={customer?.id ?? ""}
                    disabled={Boolean(docId) && Boolean(customer)}
                    onChange={(e) => {
                      setCustomer(customers.find((c) => c.id === e.target.value) ?? null);
                      setAmounts({});
                    }}
                  >
                    <option value="">Escolha o cliente</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </GlassSelect>
                )}
              </Field>
              <Field label="Data do pagamento">
                {(p) => <GlassInput id={p.id} type="date" value={issueDate} max={today} onChange={(e) => setIssueDate(e.target.value)} className="tabular" />}
              </Field>
              <Field label="Meio de pagamento">
                {(p) => (
                  <GlassSelect id={p.id} value={mechanism} onChange={(e) => setMechanism(e.target.value as PaymentMechanismCode)}>
                    {PAYMENT_MECHANISMS.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label}
                      </option>
                    ))}
                  </GlassSelect>
                )}
              </Field>
            </div>
            {shown.form.filter((m) => !m.includes("cliente")).map((m) => (
              <p key={m} role="alert" className="text-[11px] font-semibold text-danger-ink">
                {m}
              </p>
            ))}
          </GlassCard>

          <GlassCard aria-labelledby="receipt-docs" className="flex flex-col gap-4">
            <SectionHeader titleId="receipt-docs" tone="cyan" icon={<Banknote className="size-5" />} title="Documentos em aberto" description="Escreva quanto paga de cada um" />
            {!customer ? (
              <EmptyState
                title={customers.length ? "Escolha o cliente" : "Não há documentos em aberto"}
                description={
                  customers.length
                    ? "Mostramos as facturas dele que ainda têm valor por pagar."
                    : "Um recibo paga facturas emitidas. Quando houver facturas por pagar, aparecem aqui."
                }
              />
            ) : open.length === 0 ? (
              <EmptyState title="Nada em aberto" description={`${customer.name} não tem documentos por pagar.`} />
            ) : (
              <ul className="flex flex-col gap-2">
                {open.map(({ doc, settlement }) => {
                  const err = shown.allocations[doc.id];
                  const inputId = `pay-${doc.id}`;
                  return (
                    <li key={doc.id} className={cn("glass-subtle flex flex-col gap-3 rounded-control bg-white/40 p-3.5 sm:flex-row sm:items-center sm:justify-between", err && "ring-1 ring-danger")}>
                      <div className="min-w-0 text-xs">
                        <Link href={`/app/invoices/${doc.id}`} className="focus-ring rounded font-display text-sm font-bold text-ink hover:underline">
                          {doc.number}
                        </Link>
                        <p className="text-ink-subtle">
                          {formatDateIso(doc.draft.issueDate)} · vence {formatDateIso(doc.draft.dueDate)} · total {formatMoney(settlement.total)}
                        </p>
                        <p className="font-semibold text-ink-muted">Em aberto {formatMoney(settlement.open)}</p>
                      </div>
                      <div className="flex flex-col items-stretch gap-1 sm:w-48">
                        <label htmlFor={inputId} className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                          Valor pago (Kz)
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id={inputId}
                            inputMode="decimal"
                            value={amounts[doc.id] ?? ""}
                            placeholder="0,00"
                            aria-invalid={Boolean(err) || undefined}
                            aria-describedby={err ? `${inputId}-err` : undefined}
                            onChange={(e) => setAmount(doc.id, e.target.value)}
                            className="glass-input tabular min-h-10 w-full rounded-xl px-2 py-1.5 text-right text-sm font-semibold sm:text-xs"
                          />
                          <GlassButton size="sm" onClick={() => setAmount(doc.id, new Money(settlement.open).toFixed(2).replace(".", ","))}>
                            Tudo
                          </GlassButton>
                        </div>
                        {err && (
                          <span id={`${inputId}-err`} className="text-[11px] font-semibold text-danger-ink">
                            {err}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassCard>

          <GlassCard aria-labelledby="receipt-notes" className="flex flex-col gap-3">
            <h2 id="receipt-notes" className="font-display text-base font-bold text-ink">
              Observações
            </h2>
            <GlassTextarea aria-labelledby="receipt-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: referência da transferência" />
          </GlassCard>
        </div>

        <div className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-24 xl:col-span-4">
          <GlassCard aria-labelledby="receipt-total" className="flex flex-col gap-4">
            <h2 id="receipt-total" className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              Total recebido
            </h2>
            <p className="tabular font-display text-3xl font-extrabold text-blue-900">{formatMoney(total)}</p>
            <p className="text-xs leading-relaxed text-ink-muted">
              O recibo não recalcula impostos: mostra o IVA de cada documento pago. Retenções e Selo ainda não são tratados aqui.
            </p>
            <div className="flex flex-col gap-2">
              <GlassButton variant="accent" size="lg" onClick={issue}>
                <Send aria-hidden className="size-4" />
                Emitir recibo
              </GlassButton>
              <GlassButton onClick={save}>
                <Save aria-hidden className="size-4" />
                Guardar rascunho
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      </div>

      <GlassModal
        open={dialog?.kind === "blocked"}
        onClose={() => setDialog(null)}
        size="sm"
        title="Ainda não é possível emitir"
        footer={
          <>
            <GlassButton onClick={() => setDialog(null)}>Fechar</GlassButton>
            <GlassButton
              variant="accent"
              onClick={() => {
                setDialog(null);
                save();
              }}
            >
              Guardar rascunho
            </GlassButton>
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
      </GlassModal>

      <GlassModal
        open={dialog?.kind === "confirm"}
        onClose={() => setDialog(null)}
        size="sm"
        title="Emitir recibo?"
        footer={
          <>
            <GlassButton onClick={() => setDialog(null)}>Rever</GlassButton>
            <GlassButton variant="accent" onClick={confirmIssue}>
              <Send aria-hidden className="size-4" />
              Emitir
            </GlassButton>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-ink-muted">
          {customer?.name}: {formatMoney(total)}. Depois de emitido, o recibo só se anula com motivo, e os documentos voltam a ficar em aberto.
        </p>
      </GlassModal>
    </div>
  );
}

