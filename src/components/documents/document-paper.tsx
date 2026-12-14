"use client";

import { cn } from "@/lib/cn";
import { docCssVariables } from "@/lib/design/document-tokens";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";
import type { DocumentTotals } from "@/modules/invoicing/domain/calculate";
import type { TaxRate } from "@/modules/invoicing/config/tax-rates";
import { formatMoney, formatQuantity, parseDecimalInput } from "@/modules/invoicing/domain/money";
import { kwanzaAmountInWords } from "@/modules/invoicing/domain/amount-in-words";
import { getDocumentType, type DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import { PAYMENT_METHODS, formatDateIso, formatDateTimeLuanda } from "@/modules/invoicing/config/commercial-terms";
import { findExemptionReason } from "@/modules/fiscal-engine/catalog/agt-exemption-reasons";
import { BANK_ACCOUNT_KINDS } from "@/modules/company/types";
import type { CompanySnapshot } from "@/modules/documents/stored";
import { ClosingNotes, DRAFT_MARK, LABEL, MetaTable, NotesPanel, PANEL, PaperHeader, PaperTitle, TABLE_HEAD_ROW, TABLE_ROW, TotalBox, Watermark, type PaperAgtQr } from "./paper-parts";

/** Tudo o que o papel precisa, venha do editor (rascunho) ou de um documento guardado. */
export type DocumentPaperData = {
  type: DocumentTypeCode;
  number: string | null;
  state: "draft" | "issued" | "cancelled";
  company: CompanySnapshot;
  draft: InvoiceDraft;
  totals: DocumentTotals;
  rates: readonly TaxRate[];
  /** Data e hora da emissão (documentos emitidos). */
  issuedAt?: string;
};

/** Documento A4 desenhado a partir dos dados reais, igual ao PDF (desenho «Eco-Suave Corporativa»). */
/** `copyLabel`: a via impressa (Original, Duplicado, Triplicado); sem ela, o papel não leva marca de via. */
export function DocumentPaper({ data, compact, copyLabel, agtQr }: { data: DocumentPaperData; compact?: boolean; copyLabel?: string; agtQr?: PaperAgtQr | null }) {
  const { draft, totals, company } = data;
  const type = getDocumentType(data.type);
  const method = PAYMENT_METHODS.find((m) => m.id === draft.paymentMethodId)?.label;
  const visible = draft.lines.filter((l) => l.description.trim() || l.unitPrice.trim());
  const shown = compact ? visible.slice(0, 4) : visible;
  const rateById = new Map(data.rates.map((r) => [r.id, r]));
  const exemptions = [...new Set(visible.map((l) => (rateById.get(l.taxRateId)?.requiresExemptionReason ? l.exemptionCode : null)).filter(Boolean))]
    .map((code) => findExemptionReason(code))
    .filter((r) => r !== undefined);
  const watermark = data.state === "draft" ? DRAFT_MARK : data.state === "cancelled" ? "ANULADA" : null;
  const words = kwanzaAmountInWords(totals.total);
  const customer = draft.customer;
  const legal = data.state === "draft" ? `${DRAFT_MARK} · Não comunicado à AGT` : data.type === "proforma" ? "Este documento não serve de factura" : "";

  const meta: [string, string][] = [["Data do documento", formatDateIso(draft.issueDate)]];
  if (data.type !== "credit_note") meta.push([type.hasValidity ? "Válido até" : "Vencimento", formatDateIso(draft.dueDate)]);
  if (!compact) meta.push(["Emissão", data.issuedAt && data.state !== "draft" ? formatDateTimeLuanda(data.issuedAt) : "·"]);
  meta.push(["Contribuinte", customer?.taxId || "Consumidor final"]);
  if (!compact && method) meta.push(["Pagamento", method]);

  return (
    <article
      aria-label={`Documento: ${type.label}${data.number ? ` ${data.number}` : ""}`}
      style={docCssVariables()}
      className={cn(
        "doc-paper relative flex flex-col overflow-hidden bg-(--doc-paper) text-(--doc-ink)",
        compact ? "gap-3 rounded-control p-4 text-[11px] shadow-inner" : "print-area min-h-[60rem] w-full gap-4 rounded-md p-[6%] text-[11.5px] shadow-xl",
      )}
    >
      <Watermark text={watermark} cancelled={data.state === "cancelled"} compact={compact} />

      <PaperHeader
        company={company}
        customerLabel="Exmo.(s) Sr.(s)"
        customerName={customer?.name || "Cliente por escolher"}
        customerAddress={customer?.address ? [customer.address, customer.municipality, customer.province, customer.country].filter(Boolean).join(", ") : undefined}
        compact={compact}
        agtQr={agtQr}
      />

      <PaperTitle title={type.label} number={data.number} cancelled={data.state === "cancelled"} cancelledLabel="Anulada" compact={compact} copyLabel={compact ? undefined : copyLabel} />

      <MetaTable cells={meta} />

      {!compact && (
        <NotesPanel
          label="Referência"
          lines={[
            draft.origin ? (
              <>
                {data.type === "credit_note" && draft.origin.mention && <span className="font-bold uppercase text-(--doc-ink)">{draft.origin.mention} · </span>}
                Referente à <span className="tabular font-semibold text-(--doc-ink)">{draft.origin.number}</span> de {formatDateIso(draft.origin.issueDate)}
                {draft.origin.reason.trim() && <span>. Motivo: {draft.origin.reason.trim()}</span>}
              </>
            ) : null,
            draft.period ? `Período: ${formatDateIso(draft.period.start)} a ${formatDateIso(draft.period.end)}` : null,
          ]}
        />
      )}
      {!compact && <NotesPanel label="Observações" lines={[draft.notes]} />}

      {compact ? (
        <div className="relative flex flex-col gap-1">
          <div className={cn(LABEL, "flex justify-between border-b-[1.5px] border-(--doc-accent) pb-1")}>
            <span>Descrição</span>
            <span>Total</span>
          </div>
          {shown.length === 0 && <p className="py-1 text-(--doc-faint)">Sem linhas preenchidas.</p>}
          {shown.map((l) => {
            const i = draft.lines.indexOf(l);
            const qty = parseDecimalInput(l.quantity);
            return (
              <div key={l.key} className="flex justify-between gap-2 py-0.5 text-(--doc-muted)">
                <span className="truncate">
                  {l.description || "(sem descrição)"}
                  {qty && ` · ${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}`}
                </span>
                <span className="tabular shrink-0 font-semibold text-(--doc-ink)">{formatMoney(totals.lines[i]?.base ?? "0")}</span>
              </div>
            );
          })}
          {visible.length > shown.length && <p className="text-(--doc-faint)">+ {visible.length - shown.length} linha(s)</p>}
        </div>
      ) : (
        <table className="relative w-full border-collapse text-left">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th scope="col" className="px-2 py-2">Código</th>
              <th scope="col" className="px-2 py-2">Descrição</th>
              <th scope="col" className="px-2 py-2 text-right">Preço unit.</th>
              <th scope="col" className="px-2 py-2 text-right">Qtd.</th>
              <th scope="col" className="px-2 py-2 text-right">IVA %</th>
              <th scope="col" className="px-2 py-2 text-right">Desc. %</th>
              <th scope="col" className="px-2 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-2 py-2 text-(--doc-faint)">Sem linhas preenchidas.</td>
              </tr>
            )}
            {shown.map((l) => {
              const i = draft.lines.indexOf(l);
              const qty = parseDecimalInput(l.quantity);
              const price = parseDecimalInput(l.unitPrice);
              const rate = rateById.get(l.taxRateId);
              return (
                <tr key={l.key} className={TABLE_ROW}>
                  <td className="px-2 py-2 text-(--doc-muted)">{l.code || "·"}</td>
                  <td className="px-2 py-2">
                    {l.description || "(sem descrição)"}
                    {l.operationDate && <span className="block text-[10px] text-(--doc-subtle)">Operação: {formatDateIso(l.operationDate)}</span>}
                  </td>
                  <td className="tabular whitespace-nowrap px-2 py-2 text-right">{price ? formatMoney(price) : "·"}</td>
                  <td className="tabular px-2 py-2 text-right">{qty ? `${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}` : "·"}</td>
                  <td className="tabular whitespace-nowrap px-2 py-2 text-right">
                    {rate ? rate.ratePercent : "·"}
                    {rate?.requiresExemptionReason && l.exemptionCode && <span className="ml-1 text-[9px] text-(--doc-subtle)">{l.exemptionCode}</span>}
                  </td>
                  <td className="tabular px-2 py-2 text-right">{parseDecimalInput(l.discountPercent || "0") ?? "0"}</td>
                  <td className="tabular whitespace-nowrap px-2 py-2 text-right font-semibold">{formatMoney(totals.lines[i]?.base ?? "0")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {compact ? (
        <TotalBox label="Total" value={formatMoney(totals.total)} compact />
      ) : (
        <div className="relative grid break-inside-avoid grid-cols-12 gap-4">
          <div className="flex flex-col gap-2.5 col-span-7">
            {totals.taxes.length > 0 && (
              <div className={cn(PANEL, "overflow-hidden")}>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-(--doc-panel-strong)">
                      <th scope="col" className={cn(LABEL, "px-3 py-1.5")}>Imposto</th>
                      <th scope="col" className={cn(LABEL, "px-3 py-1.5 text-right")}>Incidência</th>
                      <th scope="col" className={cn(LABEL, "px-3 py-1.5 text-right")}>Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {totals.taxes.map((t) => (
                      <tr key={t.taxRateId} className="text-(--doc-muted)">
                        <td className="px-3 py-1">{t.label}</td>
                        <td className="tabular whitespace-nowrap px-3 py-1 text-right">{formatMoney(t.base)}</td>
                        <td className="tabular whitespace-nowrap px-3 py-1 text-right">{formatMoney(t.tax)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <NotesPanel label="Motivo de isenção" lines={exemptions.map((r) => `${r.code}: ${r.mention}`)} />
            <NotesPanel
              label="Dados bancários"
              lines={company.bankAccounts.map((b) => `${b.kind === "other" ? b.label : BANK_ACCOUNT_KINDS.find((k) => k.id === b.kind)?.label}: ${b.value}`)}
            />
          </div>
          <div className={cn(PANEL, "flex flex-col gap-1 self-start px-3 py-2.5 col-span-5")}>
            <p className={cn(LABEL, "mb-1")}>Sumário</p>
            <dl className="flex flex-col gap-0.5">
              {[
                ["Total ilíquido", totals.subtotal],
                ["Descontos", totals.discountTotal],
                ["Base tributável", totals.netTotal],
                ["Total de impostos", totals.taxTotal],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-(--doc-muted)">{label}</dt>
                  <dd className="tabular whitespace-nowrap">{formatMoney(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-1.5">
              <TotalBox label="Total" value={formatMoney(totals.total)} words={words} />
            </div>
          </div>
        </div>
      )}

      {!compact && (
        <div className="mt-auto">
          <ClosingNotes footer={company.footer} legal={legal} />
        </div>
      )}
    </article>
  );
}
