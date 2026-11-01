"use client";

import { useMemo } from "react";
import Link from "next/link";
import { HandCoins, Receipt, Wallet } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassLinkButton } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import { useHydrated } from "@/lib/use-hydrated";
import { Money, ZERO, formatMoney } from "@/modules/invoicing/domain/money";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { paymentMechanismLabel } from "@/modules/invoicing/config/payment-mechanisms";
import { displayStatus } from "@/modules/documents/domain/lifecycle";
import { receiptTotal } from "@/modules/documents/domain/receipts";
import { SETTLEABLE_TYPES, isIssued, settlement, settlementView } from "@/modules/documents/domain/settlement";
import { useDocuments } from "@/components/documents/use-documents";
import { StatTile } from "@/components/dashboard/stat-tile";

const PAYMENTS_FAQ: FaqItem[] = [
  {
    question: "Um recibo pode pagar várias facturas?",
    answer: "Pode, desde que sejam do mesmo cliente. Em cada factura escreve quanto foi pago, no todo ou em parte. Nunca mais do que está em aberto.",
  },
  {
    question: "E se registar um pagamento errado?",
    answer: "Um recibo emitido não se altera. Anula-se na página dele, com o motivo, e as facturas voltam a ficar em aberto. Depois registe o pagamento certo.",
  },
  {
    question: "Porque ainda não há nada por receber?",
    answer:
      "Os pagamentos registam-se sobre facturas emitidas, e a emissão abre quando o VN INVOICE estiver validado pela AGT e as séries estiverem comunicadas. Até lá pode preparar recibos em rascunho.",
  },
  {
    question: "Isto cobra os clientes por Multicaixa?",
    answer: "Não. Aqui regista o que já recebeu. A cobrança por referência Multicaixa só será ligada com documentação e credenciais oficiais.",
  },
];

/** Por receber e recibos, a partir dos documentos guardados. */
export function PaymentsOverview({ today }: { today: string }) {
  const hydrated = useHydrated();
  const { documents } = useDocuments();

  const receivable = useMemo(
    () =>
      documents
        .filter((d) => isIssued(d) && SETTLEABLE_TYPES.includes(d.type))
        .map((doc) => ({ doc, s: settlement(doc, documents), view: settlementView(doc, documents, today) }))
        .filter((r) => new Money(r.s.open).gt(0))
        .sort((a, b) => a.doc.draft.dueDate.localeCompare(b.doc.draft.dueDate)),
    [documents, today],
  );
  const receipts = useMemo(
    () => documents.filter((d) => d.type === "receipt").sort((a, b) => b.draft.issueDate.localeCompare(a.draft.issueDate) || b.updatedAt.localeCompare(a.updatedAt)),
    [documents],
  );

  const openTotal = receivable.reduce((s, r) => s.plus(r.s.open), ZERO);
  const overdueTotal = receivable.filter((r) => r.doc.draft.dueDate < today).reduce((s, r) => s.plus(r.s.open), ZERO);
  const month = today.slice(0, 7);
  const receivedThisMonth = receipts.filter((r) => isIssued(r) && r.draft.issueDate.startsWith(month)).reduce((s, r) => s.plus(receiptTotal(r.payment)), ZERO);

  const header = (
    <PageHeader
      title="Pagamentos"
      description="O que falta receber e os recibos passados."
      help={<FaqButton items={PAYMENTS_FAQ} />}
      actions={
        <GlassLinkButton href="/app/invoices/new?tipo=recibo" variant="accent">
          <Wallet aria-hidden className="size-4" />
          Registar pagamento
        </GlassLinkButton>
      }
    />
  );
  if (!hydrated) {
    return (
      <>
        {header}
        <LoadingState label="A carregar os pagamentos…" />
      </>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile label="Por receber" value={formatMoney(openTotal)} hint={`${receivable.length} ${receivable.length === 1 ? "documento" : "documentos"} em aberto`} />
        <StatTile label="Vencido" value={formatMoney(overdueTotal)} hint="Já passou a data de vencimento" tone={overdueTotal.gt(0) ? "danger" : undefined} />
        <StatTile label="Recebido este mês" value={formatMoney(receivedThisMonth)} hint="Recibos emitidos" />
      </div>

      <GlassCard aria-labelledby="receivable-title" className="flex flex-col gap-4">
        <SectionHeader titleId="receivable-title" icon={<HandCoins className="size-5" />} title="Por receber" description="Do vencimento mais antigo para o mais recente" />
        {receivable.length === 0 ? (
          <EmptyState title="Nada por receber" description="As facturas emitidas com valor em aberto aparecem aqui." />
        ) : (
          <div className="relative overflow-x-auto rounded-control border border-white/80 bg-white/35">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <caption className="sr-only">Documentos por receber</caption>
              <thead>
                <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  <th scope="col" className="px-3 py-2.5">Documento</th>
                  <th scope="col" className="px-3 py-2.5">Cliente</th>
                  <th scope="col" className="px-3 py-2.5">Vence</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Em aberto</th>
                  <th scope="col" className="px-3 py-2.5">Estado</th>
                  <th scope="col" className="px-3 py-2.5"><span className="sr-only">Acção</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {receivable.map(({ doc, s, view }) => (
                  <tr key={doc.id}>
                    <td className="px-3 py-3">
                      <Link href={`/app/invoices/${doc.id}`} className="focus-ring tabular rounded font-bold text-ink hover:underline">
                        {doc.number}
                      </Link>
                    </td>
                    <td className="px-3 py-3 font-semibold text-ink">{doc.draft.customer?.name}</td>
                    <td className="tabular px-3 py-3 text-ink-muted">{formatDateIso(doc.draft.dueDate)}</td>
                    <td className="tabular px-3 py-3 text-right font-bold text-ink">{formatMoney(s.open)}</td>
                    <td className="px-3 py-3">{view && <StatusBadge tone={view.tone}>{view.label}</StatusBadge>}</td>
                    <td className="px-3 py-3 text-right">
                      <Link href={`/app/invoices/new?tipo=recibo&documento=${doc.id}`} className="focus-ring rounded font-bold text-primary hover:underline">
                        Receber
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <GlassCard aria-labelledby="receipts-title" className="flex flex-col gap-4">
        <SectionHeader titleId="receipts-title" tone="cyan" icon={<Receipt className="size-5" />} title="Recibos" />
        {receipts.length === 0 ? (
          <EmptyState title="Ainda não há recibos" description="Cada pagamento registado fica aqui, com o meio de pagamento e as facturas que pagou." />
        ) : (
          <ul className="flex flex-col divide-y divide-white/60">
            {receipts.map((r) => {
              const status = displayStatus(r, today);
              return (
                <li key={r.id}>
                  <Link href={`/app/invoices/${r.id}`} className="focus-ring flex flex-wrap items-center justify-between gap-3 rounded px-1 py-3 text-xs hover:bg-white/40">
                    <span className="flex min-w-0 flex-col">
                      <span className="tabular font-bold text-ink">{r.number ?? "Recibo sem número"}</span>
                      <span className="text-ink-subtle">
                        {r.draft.customer?.name} · {formatDateIso(r.draft.issueDate)} · {r.payment ? paymentMechanismLabel(r.payment.mechanism) : ""}
                      </span>
                      <span className="text-ink-subtle">{(r.payment?.allocations ?? []).map((a) => a.number).join(", ")}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular font-bold text-ink">{formatMoney(receiptTotal(r.payment))}</span>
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
