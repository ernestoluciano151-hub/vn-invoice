"use client";

import { cn } from "@/lib/cn";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { kwanzaAmountInWords } from "@/modules/invoicing/domain/amount-in-words";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { paymentMechanismLabel } from "@/modules/invoicing/config/payment-mechanisms";
import { receiptTotal } from "@/modules/documents/domain/receipts";
import type { CompanySnapshot, StoredDocument } from "@/modules/documents/stored";

const DRAFT_MARK = "RASCUNHO · SEM VALOR FISCAL";

/**
 * Recibo em A4. Mostra, por documento pago, o total e o IVA tal como ficaram
 * nesse documento: o recibo não recalcula impostos. Retenções, IVA cativo e
 * Selo ainda não são tratados (P-LEG-05, P-LEG-08).
 */
export function ReceiptPaper({ receipt, company, documents }: { receipt: StoredDocument; company: CompanySnapshot; documents: readonly StoredDocument[] }) {
  const { draft, payment } = receipt;
  const total = receiptTotal(payment);
  const words = kwanzaAmountInWords(total);
  const watermark = receipt.status === "draft" ? DRAFT_MARK : receipt.status === "cancelled" ? "ANULADO" : null;

  return (
    <article
      aria-label={`Documento: Recibo${receipt.number ? ` ${receipt.number}` : ""}`}
      className="print-area relative flex min-h-[40rem] w-full flex-col gap-5 overflow-hidden rounded-md bg-white p-[6%] text-[11.5px] text-slate-900 shadow-xl"
    >
      {watermark && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span
            className={cn(
              "-rotate-[28deg] whitespace-nowrap font-display text-5xl font-extrabold tracking-widest",
              receipt.status === "cancelled" ? "text-red-700/[0.09]" : "text-slate-900/[0.05]",
            )}
          >
            {watermark}
          </span>
        </div>
      )}

      <header className="relative flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
        <div className="min-w-0">
          <p className="font-display text-base font-bold leading-tight">{company.name || "Nome da empresa por preencher"}</p>
          <p className="tabular text-slate-500">{company.taxId ? `NIF ${company.taxId}` : "NIF por preencher"}</p>
          <p className="text-slate-500">{[company.address, company.municipality, company.province].filter(Boolean).join(", ")}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-display text-lg font-extrabold uppercase leading-tight text-primary">Recibo</p>
          <p className="tabular font-bold text-slate-700">{receipt.number ?? "Número atribuído na emissão"}</p>
          {receipt.status === "cancelled" && <p className="text-[10px] font-bold uppercase text-red-700">Anulado</p>}
        </div>
      </header>

      <div className="relative grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Recebemos de</p>
          <p className="truncate font-bold">{draft.customer?.name || "Cliente por escolher"}</p>
          <p className="tabular text-slate-500">{draft.customer?.taxId ? `NIF ${draft.customer.taxId}` : "Consumidor final"}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-right">
          <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Data</dt>
          <dd className="tabular font-bold">{formatDateIso(draft.issueDate)}</dd>
          <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Meio</dt>
          <dd className="text-slate-600">{payment ? paymentMechanismLabel(payment.mechanism) : "·"}</dd>
        </dl>
      </div>

      <table className="relative w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
            <th scope="col" className="py-1.5 pr-2">Documento</th>
            <th scope="col" className="py-1.5 pr-2">Data</th>
            <th scope="col" className="py-1.5 pr-2 text-right">Total</th>
            <th scope="col" className="py-1.5 pr-2 text-right">IVA</th>
            <th scope="col" className="py-1.5 text-right">Pago</th>
          </tr>
        </thead>
        <tbody>
          {(payment?.allocations ?? []).map((a) => {
            const doc = documents.find((d) => d.id === a.documentId);
            return (
              <tr key={a.documentId} className="border-b border-slate-100 text-slate-700">
                <td className="tabular py-1.5 pr-2 font-semibold">{a.number}</td>
                <td className="tabular py-1.5 pr-2">{doc ? formatDateIso(doc.draft.issueDate) : "·"}</td>
                <td className="tabular whitespace-nowrap py-1.5 pr-2 text-right">{doc?.totals ? formatMoney(doc.totals.total) : "·"}</td>
                <td className="tabular whitespace-nowrap py-1.5 pr-2 text-right">{doc?.totals ? formatMoney(doc.totals.taxTotal) : "·"}</td>
                <td className="tabular whitespace-nowrap py-1.5 text-right font-semibold text-slate-900">{formatMoney(a.amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <footer className="relative mt-auto flex flex-col gap-1 border-t border-slate-100 pt-2">
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] font-bold uppercase text-slate-400">Total recebido</span>
          <span className="tabular text-base font-bold text-blue-900">{formatMoney(total)}</span>
        </div>
        {words && <p className="text-[10px] italic text-slate-500">{words}</p>}
        {draft.notes.trim() && <p className="mt-2 whitespace-pre-wrap text-slate-600">{draft.notes}</p>}
        {company.footer && <p className="mt-2 whitespace-pre-wrap text-[10px] text-slate-500">{company.footer}</p>}
        <p className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
          {receipt.status === "draft" ? `${DRAFT_MARK} · Não comunicado à AGT` : ""}
        </p>
      </footer>
    </article>
  );
}
