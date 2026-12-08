"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FilePlus2, FileText, Search } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GlassLinkButton } from "@/components/ui/button";
import { GlassSelect } from "@/components/ui/field";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/cn";
import { getDocumentType, type DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { displayStatus, type DisplayStatus } from "@/modules/documents/domain/lifecycle";
import { settlementView, type SettlementView } from "@/modules/documents/domain/settlement";
import type { StoredDocument } from "@/modules/documents/stored";
import { loadAgtStates } from "@/app/app/agt-actions";
import { AgtStatusBadge } from "@/components/invoicing/agt-status-badge";
import type { AgtIssuedState } from "@/modules/agt/submission/fiscal-info";
import { useDocuments } from "./use-documents";
import { documentTotals, formatDateTime } from "./document-view";

const DOCUMENT_FAQ: FaqItem[] = [
  {
    question: "Posso apagar um documento?",
    answer:
      "Só um rascunho, porque ainda não tem número. Pedimos o motivo e guardamos esse registo. Um documento com número nunca é apagado: a pró-forma anula-se com motivo e continua na lista como anulada.",
  },
  {
    question: "E se me enganar numa factura emitida?",
    answer:
      "Uma factura emitida não se altera nem se apaga. Na página dela, carregue em Criar nota de crédito: escolhe anulação ou rectificação, escreve o motivo e só pode creditar o que a factura tinha. Se a factura já tiver recibo, anule primeiro o recibo. Assim o SAF-T fica sem números em falta.",
  },
  {
    question: "Porque ainda não consigo emitir facturas?",
    answer:
      "A emissão de facturas abre quando o VN INVOICE estiver validado pela AGT e as séries estiverem comunicadas. Uma factura feita antes disso considera-se não emitida. Até lá pode preparar e guardar rascunhos, e emitir pró-formas, que não têm valor fiscal.",
  },
  {
    question: "Como registo um pagamento?",
    answer:
      "Na página da factura emitida, carregue em Registar pagamento. O recibo pode pagar várias facturas do mesmo cliente e só uma parte de cada uma. A factura passa a paga, paga em parte ou por pagar, e o pagamento fica no histórico dela.",
  },
  {
    question: "Como passo uma pró-forma a factura?",
    answer:
      "Abra a pró-forma emitida e carregue em Converter em factura. Criamos um rascunho de factura com o mesmo cliente e os mesmos itens, ligado à pró-forma.",
  },
  {
    question: "Onde ficam guardados os documentos?",
    answer: "Por agora, neste navegador. Quando a conta passar para o servidor, os documentos passam consigo.",
  },
];

type StatusFilter = "all" | DisplayStatus["key"];

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "draft", label: "Rascunhos" },
  { key: "issued", label: "Emitidos" },
  { key: "accepted", label: "Aceites" },
  { key: "refused", label: "Recusadas" },
  { key: "converted", label: "Convertidas" },
  { key: "expired", label: "Expiradas" },
  { key: "cancelled", label: "Anuladas" },
];

const TYPE_FILTERS: { key: "all" | DocumentTypeCode; label: string }[] = [
  { key: "all", label: "Todos os tipos" },
  { key: "invoice", label: "Facturas" },
  { key: "invoice_receipt", label: "Facturas-recibo" },
  { key: "proforma", label: "Pró-formas" },
  { key: "credit_note", label: "Notas de crédito" },
  { key: "debit_note", label: "Notas de débito" },
  { key: "receipt", label: "Recibos" },
  { key: "advance_invoice", label: "Adiantamentos" },
  { key: "global_invoice", label: "Facturas globais" },
];

type Row = { doc: StoredDocument; status: DisplayStatus; payment: SettlementView | null; total: string };

export function DocumentsManager({ today }: { today: string }) {
  const hydrated = useHydrated();
  const { documents, deletedDrafts } = useDocuments();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | DocumentTypeCode>("all");
  const router = useRouter();
  // Estado na AGT de cada documento com número da AGT, lido de novo a cada visita (muda sem passar pelo browser).
  const [agtStates, setAgtStates] = useState<Record<string, AgtIssuedState>>({});
  useEffect(() => {
    let active = true;
    void loadAgtStates().then((r) => {
      if (active && r.ok) setAgtStates(r.value);
    });
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo<Row[]>(
    () =>
      documents
        .map((doc) => ({ doc, status: displayStatus(doc, today), payment: settlementView(doc, documents, today), total: documentTotals(doc, today).total }))
        .sort((a, b) => b.doc.updatedAt.localeCompare(a.doc.updatedAt)),
    [documents, today],
  );

  const counts = useMemo(() => {
    const c = new Map<StatusFilter, number>();
    for (const r of rows) {
      if (typeFilter !== "all" && r.doc.type !== typeFilter) continue;
      c.set(r.status.key, (c.get(r.status.key) ?? 0) + 1);
      if (r.status.key !== "cancelled") c.set("all", (c.get("all") ?? 0) + 1);
    }
    return c;
  }, [rows, typeFilter]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(({ doc, status }) => {
      if (typeFilter !== "all" && doc.type !== typeFilter) return false;
      // As anuladas só aparecem quando se pedem, para não encherem a lista.
      if (statusFilter === "all" ? status.key === "cancelled" : status.key !== statusFilter) return false;
      if (!q) return true;
      const c = doc.draft.customer;
      return (doc.number ?? "").toLowerCase().includes(q) || (c?.name ?? "").toLowerCase().includes(q) || (c?.taxId ?? "").toLowerCase().includes(q);
    });
  }, [rows, query, statusFilter, typeFilter]);

  const header = (
    <PageHeader
      title="Documentos"
      description="Facturas, pró-formas, notas, recibos e rascunhos, num só sítio."
      help={<FaqButton items={DOCUMENT_FAQ} />}
      actions={
        <div className="flex flex-wrap gap-2">
          <GlassLinkButton href="/app/invoices/new?tipo=proforma">
            <FileText aria-hidden className="size-4 text-primary" />
            Nova pró-forma
          </GlassLinkButton>
          <GlassLinkButton href="/app/invoices/new" variant="accent">
            <FilePlus2 aria-hidden className="size-4" />
            Nova factura
          </GlassLinkButton>
        </div>
      }
    />
  );

  if (!hydrated) {
    return (
      <>
        {header}
        <LoadingState label="A carregar os documentos…" />
      </>
    );
  }

  const hiddenCancelled = statusFilter === "all" ? (counts.get("cancelled") ?? 0) : 0;

  return (
    <>
      {header}

      <GlassCard className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-sm">
            <label htmlFor="document-search" className="sr-only">
              Pesquisar documentos
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              id="document-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar por número, cliente ou NIF…"
              className="glass-input min-h-10 w-full rounded-control py-2 pl-10 pr-4 text-sm font-medium sm:text-xs"
            />
          </div>
          <div className="w-full sm:w-48">
            <label htmlFor="document-type" className="sr-only">
              Tipo de documento
            </label>
            <GlassSelect id="document-type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}>
              {TYPE_FILTERS.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </GlassSelect>
          </div>
        </div>

        <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => {
            const n = counts.get(f.key) ?? 0;
            if (f.key !== "all" && n === 0 && statusFilter !== f.key) return null;
            const active = statusFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(f.key)}
                className={cn(
                  "focus-ring rounded-full border px-3 py-1 text-[11px] font-bold transition-colors",
                  active ? "border-blue-300 bg-blue-600 text-white" : "border-white/80 bg-white/50 text-ink-muted hover:bg-white/80",
                )}
              >
                {f.label} <span className={cn("tabular", active ? "text-blue-100" : "text-ink-subtle")}>{n}</span>
              </button>
            );
          })}
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={<FileText className="size-5" />}
            title={documents.length ? "Nenhum documento corresponde aos filtros" : "Ainda não há documentos"}
            description={
              documents.length
                ? "Experimente outro estado ou limpe a pesquisa."
                : "Comece por uma pró-forma ou prepare o rascunho de uma factura."
            }
            action={
              !documents.length && (
                <GlassLinkButton href="/app/invoices/new?tipo=proforma" variant="accent">
                  <FileText aria-hidden className="size-4" />
                  Nova pró-forma
                </GlassLinkButton>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-control border border-white/80 bg-white/35">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <caption className="sr-only">Documentos</caption>
              <thead>
                <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  <th scope="col" className="px-3 py-2.5">Documento</th>
                  <th scope="col" className="px-3 py-2.5">Cliente</th>
                  <th scope="col" className="px-3 py-2.5">Data</th>
                  <th scope="col" className="px-3 py-2.5">Vencimento / validade</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Total</th>
                  <th scope="col" className="px-3 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {visible.map(({ doc, status, payment, total }) => {
                  const href = `/app/invoices/${doc.id}`;
                  return (
                    <tr key={doc.id} onClick={() => router.push(href)} className="cursor-pointer hover:bg-white/50">
                      <td className="px-3 py-3">
                        <Link href={href} onClick={(e) => e.stopPropagation()} className="focus-ring flex flex-col rounded">
                          <span className="tabular font-bold text-ink">{doc.number ?? "Sem número"}</span>
                          <span className="text-[11px] text-ink-subtle">{getDocumentType(doc.type).shortLabel}</span>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <span className="flex flex-col">
                          <span className="font-semibold text-ink">{doc.draft.customer?.name ?? "Sem cliente"}</span>
                          {doc.draft.customer?.taxId && <span className="tabular text-[11px] text-ink-subtle">NIF {doc.draft.customer.taxId}</span>}
                        </span>
                      </td>
                      <td className="tabular px-3 py-3 text-ink-muted">{formatDateIso(doc.draft.issueDate)}</td>
                      <td className="tabular px-3 py-3 text-ink-muted">{formatDateIso(doc.draft.dueDate)}</td>
                      <td className="tabular px-3 py-3 text-right font-bold text-ink">{formatMoney(total)}</td>
                      <td className="px-3 py-3">
                        <span className="flex flex-wrap gap-1">
                          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                          {payment && <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>}
                          {agtStates[doc.id] && <AgtStatusBadge state={agtStates[doc.id]} />}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {hiddenCancelled > 0 && (
          <button
            type="button"
            onClick={() => setStatusFilter("cancelled")}
            className="focus-ring w-fit rounded text-[11px] font-semibold text-ink-subtle hover:text-ink"
          >
            {hiddenCancelled === 1 ? "Ver o documento anulado" : `Ver os ${hiddenCancelled} documentos anulados`}
          </button>
        )}
      </GlassCard>

      {deletedDrafts.length > 0 && (
        <details className="glass mt-5 rounded-glass p-4 text-xs">
          <summary className="focus-ring cursor-pointer rounded font-bold text-ink-muted">
            Rascunhos apagados ({deletedDrafts.length})
          </summary>
          <ul className="mt-3 flex flex-col gap-2">
            {[...deletedDrafts]
              .sort((a, b) => b.at.localeCompare(a.at))
              .map((r) => (
                <li key={r.id} className="flex flex-col gap-0.5 border-t border-white/60 pt-2">
                  <span className="font-semibold text-ink">
                    {getDocumentType(r.type).shortLabel}
                    {r.customerName ? ` para ${r.customerName}` : ""}
                  </span>
                  <span className="text-ink-muted">{r.reason}</span>
                  <span className="text-[11px] text-ink-subtle">
                    {formatDateTime(r.at)} · {r.actor}
                  </span>
                </li>
              ))}
          </ul>
        </details>
      )}
    </>
  );
}
