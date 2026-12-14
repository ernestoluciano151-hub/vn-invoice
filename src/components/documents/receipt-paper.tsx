"use client";

import { docCssVariables } from "@/lib/design/document-tokens";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { kwanzaAmountInWords } from "@/modules/invoicing/domain/amount-in-words";
import { formatDateIso, formatDateTimeLuanda } from "@/modules/invoicing/config/commercial-terms";
import { paymentMechanismLabel } from "@/modules/invoicing/config/payment-mechanisms";
import { receiptTotal } from "@/modules/documents/domain/receipts";
import type { CompanySnapshot, StoredDocument } from "@/modules/documents/stored";
import { ClosingNotes, DRAFT_MARK, MetaTable, NotesPanel, PaperHeader, PaperTitle, TABLE_HEAD_ROW, TABLE_ROW, TotalBox, Watermark, type PaperAgtQr } from "./paper-parts";

/**
 * Recibo em A4, igual ao PDF (desenho «Eco-Suave Corporativa»). Mostra, por documento pago, o total e o IVA
 * tal como ficaram nesse documento: o recibo não recalcula impostos. Retenções, IVA cativo e Selo ainda não
 * são tratados (P-LEG-05, P-LEG-08).
 */
export function ReceiptPaper({
  receipt,
  company,
  documents,
  copyLabel,
  agtQr,
}: {
  receipt: StoredDocument;
  company: CompanySnapshot;
  documents: readonly StoredDocument[];
  copyLabel?: string;
  agtQr?: PaperAgtQr | null;
}) {
  const { draft, payment } = receipt;
  const total = receiptTotal(payment);
  const words = kwanzaAmountInWords(total);
  const watermark = receipt.status === "draft" ? DRAFT_MARK : receipt.status === "cancelled" ? "ANULADO" : null;
  const customer = draft.customer;

  return (
    <article
      aria-label={`Documento: Recibo${receipt.number ? ` ${receipt.number}` : ""}`}
      style={docCssVariables()}
      className="doc-paper print-area relative flex min-h-[40rem] w-full flex-col gap-4 overflow-hidden rounded-md bg-(--doc-paper) p-[6%] text-[11.5px] text-(--doc-ink) shadow-xl"
    >
      <Watermark text={watermark} cancelled={receipt.status === "cancelled"} />

      <PaperHeader
        company={company}
        customerLabel="Recebemos de"
        customerName={customer?.name || "Cliente por escolher"}
        customerAddress={customer?.address ? [customer.address, customer.municipality, customer.province, customer.country].filter(Boolean).join(", ") : undefined}
        agtQr={agtQr}
      />

      <PaperTitle title="Recibo" number={receipt.number} cancelled={receipt.status === "cancelled"} cancelledLabel="Anulado" copyLabel={copyLabel} />

      <MetaTable
        cells={[
          ["Data do recibo", formatDateIso(draft.issueDate)],
          ["Emissão", receipt.issuedAt && receipt.status !== "draft" ? formatDateTimeLuanda(receipt.issuedAt) : "·"],
          ["Contribuinte", customer?.taxId || "Consumidor final"],
          ["Meio de pagamento", payment ? paymentMechanismLabel(payment.mechanism) : "·"],
        ]}
      />

      <NotesPanel label="Observações" lines={[draft.notes]} />

      <table className="relative w-full border-collapse text-left">
        <thead>
          <tr className={TABLE_HEAD_ROW}>
            <th scope="col" className="px-2 py-2">Documento</th>
            <th scope="col" className="px-2 py-2">Data</th>
            <th scope="col" className="px-2 py-2 text-right">Total</th>
            <th scope="col" className="px-2 py-2 text-right">IVA</th>
            <th scope="col" className="px-2 py-2 text-right">Valor pago</th>
          </tr>
        </thead>
        <tbody>
          {(payment?.allocations ?? []).length === 0 && (
            <tr>
              <td colSpan={5} className="px-2 py-2 text-(--doc-faint)">Sem documentos imputados.</td>
            </tr>
          )}
          {(payment?.allocations ?? []).map((a) => {
            const doc = documents.find((d) => d.id === a.documentId);
            return (
              <tr key={a.documentId} className={TABLE_ROW}>
                <td className="tabular px-2 py-2 font-semibold">{a.number}</td>
                <td className="tabular px-2 py-2">{doc ? formatDateIso(doc.draft.issueDate) : "·"}</td>
                <td className="tabular whitespace-nowrap px-2 py-2 text-right">{doc?.totals ? formatMoney(doc.totals.total) : "·"}</td>
                <td className="tabular whitespace-nowrap px-2 py-2 text-right">{doc?.totals ? formatMoney(doc.totals.taxTotal) : "·"}</td>
                <td className="tabular whitespace-nowrap px-2 py-2 text-right font-semibold">{formatMoney(a.amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="relative grid grid-cols-12">
        <div className="col-span-5 col-start-8">
          <TotalBox label="Total recebido" value={formatMoney(total)} words={words} />
        </div>
      </div>

      <div className="mt-auto">
        <ClosingNotes footer={company.footer} legal={receipt.status === "draft" ? `${DRAFT_MARK} · Não comunicado à AGT` : ""} />
      </div>
    </article>
  );
}
