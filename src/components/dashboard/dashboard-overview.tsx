"use client";

import { useMemo } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Clock, FilePlus2, FileText, HandCoins, History, ListChecks } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassLinkButton } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/cn";
import { Money, ZERO, formatMoney } from "@/modules/invoicing/domain/money";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { displayStatus, validityDaysLeft } from "@/modules/documents/domain/lifecycle";
import { companyIssueErrors } from "@/modules/documents/domain/snapshot";
import { SETTLEABLE_TYPES, isIssued, settlement, settlementView } from "@/modules/documents/domain/settlement";
import { useDocuments } from "@/components/documents/use-documents";
import { documentTotals } from "@/components/documents/document-view";
import { useCompanySettings } from "@/components/settings/use-company-settings";
import { useCustomerBook } from "@/components/customers/use-customer-book";
import { useItemCatalog } from "@/components/products/use-item-catalog";
import { StatTile } from "./stat-tile";

/** Tipos que contam como facturação (a nota de crédito desconta). */
const BILLED_TYPES = ["invoice", "invoice_receipt", "global_invoice", "advance_invoice", "debit_note"] as const;

/** Visão geral calculada a partir dos documentos, clientes e itens guardados. */
export function DashboardOverview({ today }: { today: string }) {
  const hydrated = useHydrated();
  const { documents } = useDocuments();
  const { company } = useCompanySettings();
  const { customers } = useCustomerBook();
  const { items } = useItemCatalog();

  const data = useMemo(() => {
    const month = today.slice(0, 7);
    const issued = documents.filter(isIssued);
    const billed = issued
      .filter((d) => d.draft.issueDate.startsWith(month))
      .reduce((s, d) => {
        const total = d.totals?.total ?? "0";
        if (d.type === "credit_note") return s.minus(total);
        return (BILLED_TYPES as readonly string[]).includes(d.type) ? s.plus(total) : s;
      }, ZERO);

    const pending = issued.filter((d) => d.type === "proforma" && d.response === "pending" && !d.links.some((l) => l.relation === "converted_to"));
    const pendingValue = pending.reduce((s, d) => s.plus(d.totals?.total ?? "0"), ZERO);
    const expiring = pending
      .map((doc) => ({ doc, days: validityDaysLeft(doc, today) }))
      .filter((r): r is { doc: (typeof r)["doc"]; days: number } => r.days !== null && r.days <= 3)
      .sort((a, b) => a.days - b.days);

    const receivable = issued
      .filter((d) => SETTLEABLE_TYPES.includes(d.type))
      .map((doc) => ({ doc, s: settlement(doc, documents), view: settlementView(doc, documents, today) }))
      .filter((r) => new Money(r.s.open).gt(0))
      .sort((a, b) => a.doc.draft.dueDate.localeCompare(b.doc.draft.dueDate));
    const openTotal = receivable.reduce((s, r) => s.plus(r.s.open), ZERO);
    const overdue = receivable.filter((r) => r.doc.draft.dueDate < today);

    const drafts = documents.filter((d) => d.status === "draft");
    const recent = [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
    return { billed, pending, pendingValue, expiring, receivable, openTotal, overdue, drafts, recent };
  }, [documents, today]);

  const setup = [
    { done: companyIssueErrors(company).length === 0, label: "Dados da empresa completos", href: "/app/settings" },
    { done: customers.length > 0, label: "Primeiro cliente", href: "/app/customers" },
    { done: items.length > 0, label: "Primeiro produto ou serviço", href: "/app/products" },
    { done: documents.some(isIssued), label: "Primeira pró-forma emitida", href: "/app/invoices/new?tipo=proforma" },
  ];
  const setupLeft = setup.filter((s) => !s.done).length;

  const header = (
    <PageHeader
      title={company.name ? `Olá, ${company.name}` : "Dashboard"}
      description="O que está pendente hoje e como vai a facturação do mês."
      actions={
        <div className="flex flex-wrap gap-2">
          <GlassLinkButton href="/app/invoices/new?tipo=proforma">
            <FileText aria-hidden className="size-4 text-primary" />
            Nova pró-forma
          </GlassLinkButton>
          <GlassLinkButton href="/app/invoices/new" variant="accent">
            <FilePlus2 aria-hidden className="size-4" />
            Novo documento
          </GlassLinkButton>
        </div>
      }
    />
  );
  if (!hydrated) {
    return (
      <>
        {header}
        <LoadingState label="A preparar o resumo…" />
      </>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}

      {setupLeft > 0 && (
        <GlassCard aria-labelledby="setup-title" className="flex flex-col gap-3">
          <SectionHeader
            titleId="setup-title"
            icon={<ListChecks className="size-5" />}
            title="Para começar"
            description={setupLeft === 1 ? "Falta um passo." : `Faltam ${setupLeft} passos.`}
          />
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {setup.map((s) => (
              <li key={s.label}>
                <Link
                  href={s.href}
                  className={cn(
                    "focus-ring glass-subtle flex items-center gap-2.5 rounded-control px-3.5 py-3 text-xs font-semibold",
                    s.done ? "text-ink-subtle" : "text-ink hover:bg-white/60",
                  )}
                >
                  {s.done ? <CheckCircle2 aria-hidden className="size-4 text-success" /> : <Circle aria-hidden className="size-4 text-ink-faint" />}
                  <span>
                    {s.label}
                    <span className="sr-only">{s.done ? " (feito)" : " (por fazer)"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Facturado este mês"
          value={formatMoney(data.billed)}
          hint="Documentos fiscais emitidos, menos notas de crédito. A emissão abre com a validação da AGT."
        />
        <StatTile
          label="Por receber"
          value={formatMoney(data.openTotal)}
          hint={data.overdue.length ? `${data.overdue.length} ${data.overdue.length === 1 ? "documento vencido" : "documentos vencidos"}` : "Nada vencido"}
          tone={data.overdue.length ? "danger" : undefined}
        />
        <StatTile
          label="Pró-formas à espera"
          value={formatMoney(data.pendingValue)}
          hint={
            data.expiring.length
              ? `${data.pending.length} à espera de resposta, ${data.expiring.length} a terminar a validade`
              : `${data.pending.length} à espera de resposta do cliente`
          }
          tone={data.expiring.length ? "warning" : undefined}
        />
        <StatTile
          label="Rascunhos"
          value={String(data.drafts.length)}
          hint={data.drafts.length ? "Por terminar ou à espera da emissão" : "Nenhum por terminar"}
          action={
            data.drafts.length > 0 && (
              <Link href="/app/invoices" className="focus-ring rounded text-xs font-bold text-primary hover:underline">
                Ver documentos
              </Link>
            )
          }
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <GlassCard aria-labelledby="expiring-title" className="flex flex-col gap-3">
          <SectionHeader titleId="expiring-title" tone="indigo" icon={<Clock className="size-5" />} title="Validade a terminar" description="Pró-formas à espera de resposta, nos próximos 3 dias" />
          {data.expiring.length === 0 ? (
            <EmptyState title="Nenhuma a terminar" description="Quando uma pró-forma estiver perto do fim da validade, aparece aqui." />
          ) : (
            <ul className="flex flex-col divide-y divide-white/60">
              {data.expiring.map(({ doc, days }) => (
                <li key={doc.id}>
                  <Link href={`/app/invoices/${doc.id}`} className="focus-ring flex items-center justify-between gap-3 rounded px-1 py-2.5 text-xs hover:bg-white/40">
                    <span className="flex min-w-0 flex-col">
                      <span className="tabular font-bold text-ink">{doc.number}</span>
                      <span className="truncate text-ink-subtle">{doc.draft.customer?.name}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end">
                      <span className="tabular font-bold text-ink">{formatMoney(doc.totals?.total ?? "0")}</span>
                      <span className={cn("font-semibold", days < 0 ? "text-danger-ink" : "text-warning-ink")}>
                        {days < 0 ? `Terminou a ${formatDateIso(doc.draft.dueDate)}` : days === 0 ? "Termina hoje" : `Faltam ${days} ${days === 1 ? "dia" : "dias"}`}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </GlassCard>

        <GlassCard aria-labelledby="receivable-title" className="flex flex-col gap-3">
          <SectionHeader
            titleId="receivable-title"
            tone="cyan"
            icon={<HandCoins className="size-5" />}
            title="Por receber"
            description="Os vencimentos mais antigos primeiro"
            action={
              data.receivable.length > 0 ? (
                <Link href="/app/payments" className="focus-ring rounded text-xs font-bold text-primary hover:underline">
                  Ver pagamentos
                </Link>
              ) : undefined
            }
          />
          {data.receivable.length === 0 ? (
            <EmptyState title="Nada por receber" description="As facturas emitidas com valor em aberto aparecem aqui." />
          ) : (
            <ul className="flex flex-col divide-y divide-white/60">
              {data.receivable.slice(0, 5).map(({ doc, s, view }) => (
                <li key={doc.id}>
                  <Link href={`/app/invoices/${doc.id}`} className="focus-ring flex items-center justify-between gap-3 rounded px-1 py-2.5 text-xs hover:bg-white/40">
                    <span className="flex min-w-0 flex-col">
                      <span className="tabular font-bold text-ink">{doc.number}</span>
                      <span className="truncate text-ink-subtle">
                        {doc.draft.customer?.name} · vence {formatDateIso(doc.draft.dueDate)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular font-bold text-ink">{formatMoney(s.open)}</span>
                      {view && <StatusBadge tone={view.tone}>{view.label}</StatusBadge>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      </div>

      <GlassCard aria-labelledby="recent-title" className="flex flex-col gap-3">
        <SectionHeader titleId="recent-title" icon={<History className="size-5" />} title="Últimos documentos" description="Os que mudaram há menos tempo" />
        {data.recent.length === 0 ? (
          <EmptyState
            title="Ainda não há documentos"
            description="Comece por uma pró-forma: não tem valor fiscal e já pode ser emitida."
            action={
              <GlassLinkButton href="/app/invoices/new?tipo=proforma" variant="accent">
                <FileText aria-hidden className="size-4" />
                Nova pró-forma
              </GlassLinkButton>
            }
          />
        ) : (
          <ul className="flex flex-col divide-y divide-white/60">
            {data.recent.map((doc) => {
              const status = displayStatus(doc, today);
              return (
                <li key={doc.id}>
                  <Link href={`/app/invoices/${doc.id}`} className="focus-ring flex flex-wrap items-center justify-between gap-3 rounded px-1 py-2.5 text-xs hover:bg-white/40">
                    <span className="flex min-w-0 flex-col">
                      <span className="tabular font-bold text-ink">{doc.number ?? `${getDocumentType(doc.type).shortLabel} (rascunho)`}</span>
                      <span className="truncate text-ink-subtle">
                        {getDocumentType(doc.type).shortLabel} · {doc.draft.customer?.name ?? "Sem cliente"} · {formatDateIso(doc.draft.issueDate)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular font-bold text-ink">{formatMoney(documentTotals(doc, today).total)}</span>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>
    </div>
  );
}
