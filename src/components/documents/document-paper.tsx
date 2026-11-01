"use client";

import { cn } from "@/lib/cn";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";
import type { DocumentTotals } from "@/modules/invoicing/domain/calculate";
import type { TaxRate } from "@/modules/invoicing/config/tax-rates";
import { formatMoney, formatQuantity, parseDecimalInput } from "@/modules/invoicing/domain/money";
import { kwanzaAmountInWords } from "@/modules/invoicing/domain/amount-in-words";
import { getDocumentType, type DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import { PAYMENT_METHODS, formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { findExemptionReason } from "@/modules/fiscal-engine/catalog/agt-exemption-reasons";
import { BANK_ACCOUNT_KINDS } from "@/modules/company/types";
import type { CompanySnapshot } from "@/modules/documents/stored";

/** Tudo o que o papel precisa, venha do editor (rascunho) ou de um documento guardado. */
export type DocumentPaperData = {
  type: DocumentTypeCode;
  number: string | null;
  state: "draft" | "issued" | "cancelled";
  company: CompanySnapshot;
  draft: InvoiceDraft;
  totals: DocumentTotals;
  rates: readonly TaxRate[];
};

const DRAFT_MARK = "RASCUNHO · SEM VALOR FISCAL";

function companyLines(c: CompanySnapshot): string[] {
  return [
    [c.address, c.municipality, c.province].filter(Boolean).join(", "),
    [c.phone && `Telefone: ${c.phone}`, c.email && `Email: ${c.email}`].filter(Boolean).join(" · "),
    c.website ?? "",
  ].filter(Boolean);
}

/** Documento A4 desenhado a partir dos dados reais. */
export function DocumentPaper({ data, compact }: { data: DocumentPaperData; compact?: boolean }) {
  const { draft, totals, company } = data;
  const type = getDocumentType(data.type);
  const isProforma = data.type === "proforma";
  const method = PAYMENT_METHODS.find((m) => m.id === draft.paymentMethodId)?.label;
  const visible = draft.lines.filter((l) => l.description.trim() || l.unitPrice.trim());
  const shown = compact ? visible.slice(0, 4) : visible;
  const rateById = new Map(data.rates.map((r) => [r.id, r]));
  const exemptions = [...new Set(visible.map((l) => (rateById.get(l.taxRateId)?.requiresExemptionReason ? l.exemptionCode : null)).filter(Boolean))]
    .map((code) => findExemptionReason(code))
    .filter((r) => r !== undefined);
  const watermark = data.state === "draft" ? DRAFT_MARK : data.state === "cancelled" ? "ANULADA" : null;
  const words = kwanzaAmountInWords(totals.total);

  return (
    <article
      aria-label={`Documento: ${type.label}${data.number ? ` ${data.number}` : ""}`}
      className={cn(
        "relative flex flex-col overflow-hidden bg-white text-slate-900",
        compact ? "gap-3 rounded-control p-4 text-[11px] shadow-inner" : "print-area min-h-[60rem] w-full gap-5 rounded-md p-[6%] text-[11.5px] shadow-xl",
      )}
    >
      {watermark && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span
            className={cn(
              "-rotate-[28deg] whitespace-nowrap font-display font-extrabold tracking-widest",
              data.state === "cancelled" ? "text-red-700/[0.09]" : "text-slate-900/[0.05]",
              compact ? "text-2xl" : "text-5xl",
            )}
          >
            {watermark}
          </span>
        </div>
      )}

      <header className="relative flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
        <div className="flex min-w-0 items-start gap-3">
          {!compact && company.logoDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- imagem local (data URL)
            <img src={company.logoDataUrl} alt="" className="max-h-16 max-w-28 object-contain" />
          )}
          <div className="min-w-0">
            <p className={cn("font-display font-bold leading-tight", compact ? "text-sm" : "text-base")}>{company.name || "Nome da empresa por preencher"}</p>
            <p className="tabular text-slate-500">{company.taxId ? `NIF ${company.taxId}` : "NIF por preencher"}</p>
            {!compact && companyLines(company).map((l) => <p key={l} className="text-slate-500">{l}</p>)}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn("font-display font-extrabold uppercase leading-tight text-primary", compact ? "text-sm" : "text-lg")}>{type.label}</p>
          <p className="tabular font-bold text-slate-700">{data.number ?? "Número atribuído na emissão"}</p>
          {data.state === "cancelled" && <p className="text-[10px] font-bold uppercase text-red-700">Anulada</p>}
        </div>
      </header>

      <div className="relative grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Exmo.(s) Sr.(s)</p>
          <p className="truncate font-bold">{draft.customer?.name || "Cliente por escolher"}</p>
          <p className="tabular text-slate-500">{draft.customer?.taxId ? `NIF ${draft.customer.taxId}` : "Consumidor final"}</p>
          {!compact && draft.customer?.address && (
            <p className="text-slate-500">
              {[draft.customer.address, draft.customer.municipality, draft.customer.province, draft.customer.country].filter(Boolean).join(", ")}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-right">
          <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Data</dt>
          <dd className="tabular font-bold">{formatDateIso(draft.issueDate)}</dd>
          {data.type !== "credit_note" && (
            <>
              <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{type.hasValidity ? "Válido até" : "Vencimento"}</dt>
              <dd className="tabular font-bold">{formatDateIso(draft.dueDate)}</dd>
            </>
          )}
          {!compact && method && (
            <>
              <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Pagamento</dt>
              <dd className="text-slate-600">{method}</dd>
            </>
          )}
        </dl>
      </div>

      {(draft.origin || draft.period) && (
        <div className="relative rounded-xl border border-slate-100 px-3 py-2 text-slate-600">
          {draft.origin && (
            <p>
              {data.type === "credit_note" && draft.origin.mention && (
                <span className="font-bold uppercase text-slate-800">{draft.origin.mention} · </span>
              )}
              Referente à <span className="tabular font-bold text-slate-800">{draft.origin.number}</span> de {formatDateIso(draft.origin.issueDate)}
              {draft.origin.reason.trim() && <span>. Motivo: {draft.origin.reason.trim()}</span>}
            </p>
          )}
          {draft.period && (
            <p>
              Período: <span className="tabular font-bold text-slate-800">{formatDateIso(draft.period.start)}</span> a{" "}
              <span className="tabular font-bold text-slate-800">{formatDateIso(draft.period.end)}</span>
            </p>
          )}
        </div>
      )}

      {compact ? (
        <div className="relative flex flex-col gap-1">
          <div className="flex justify-between border-b border-slate-100 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span>Descrição</span>
            <span>Total líq.</span>
          </div>
          {shown.length === 0 && <p className="py-1 text-slate-400">Sem linhas preenchidas.</p>}
          {shown.map((l) => {
            const i = draft.lines.indexOf(l);
            const qty = parseDecimalInput(l.quantity);
            return (
              <div key={l.key} className="flex justify-between gap-2 py-0.5 text-slate-700">
                <span className="truncate">
                  {l.description || "(sem descrição)"}
                  {qty && ` · ${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}`}
                </span>
                <span className="tabular shrink-0 font-semibold text-slate-900">{formatMoney(totals.lines[i]?.base ?? "0")}</span>
              </div>
            );
          })}
          {visible.length > shown.length && <p className="text-slate-400">+ {visible.length - shown.length} linha(s)</p>}
        </div>
      ) : (
        <table className="relative w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
              <th scope="col" className="py-1.5 pr-2">Código</th>
              <th scope="col" className="py-1.5 pr-2">Descrição</th>
              <th scope="col" className="py-1.5 pr-2 text-right">Qtd.</th>
              <th scope="col" className="py-1.5 pr-2 text-right">Preço</th>
              <th scope="col" className="py-1.5 pr-2 text-right">Desc.</th>
              <th scope="col" className="py-1.5 pr-2 text-right">IVA</th>
              <th scope="col" className="py-1.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="py-2 text-slate-400">Sem linhas preenchidas.</td>
              </tr>
            )}
            {shown.map((l) => {
              const i = draft.lines.indexOf(l);
              const qty = parseDecimalInput(l.quantity);
              const price = parseDecimalInput(l.unitPrice);
              const rate = rateById.get(l.taxRateId);
              return (
                <tr key={l.key} className="border-b border-slate-100 align-top text-slate-700">
                  <td className="py-1.5 pr-2 text-slate-500">{l.code || "·"}</td>
                  <td className="py-1.5 pr-2">
                    {l.description || "(sem descrição)"}
                    {l.operationDate && <span className="block text-[10px] text-slate-400">Operação: {formatDateIso(l.operationDate)}</span>}
                  </td>
                  <td className="tabular py-1.5 pr-2 text-right">{qty ? `${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}` : "·"}</td>
                  <td className="tabular whitespace-nowrap py-1.5 pr-2 text-right">{price ? formatMoney(price) : "·"}</td>
                  <td className="tabular py-1.5 pr-2 text-right">{parseDecimalInput(l.discountPercent || "0") ?? "0"}%</td>
                  <td className="tabular whitespace-nowrap py-1.5 pr-2 text-right">
                    {rate ? `${rate.ratePercent}%` : "·"}
                    {rate?.requiresExemptionReason && l.exemptionCode ? ` ${l.exemptionCode}` : ""}
                  </td>
                  <td className="tabular whitespace-nowrap py-1.5 text-right font-semibold text-slate-900">{formatMoney(totals.lines[i]?.base ?? "0")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {!compact && (
        <div className="relative grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            {totals.taxes.length > 0 && (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                    <th scope="col" className="py-1">Imposto</th>
                    <th scope="col" className="py-1 text-right">Incidência</th>
                    <th scope="col" className="py-1 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {totals.taxes.map((t) => (
                    <tr key={t.taxRateId} className="text-slate-600">
                      <td className="py-0.5">{t.label}</td>
                      <td className="tabular py-0.5 text-right">{formatMoney(t.base)}</td>
                      <td className="tabular py-0.5 text-right">{formatMoney(t.tax)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {exemptions.map((r) => (
              <p key={r.code} className="text-[10px] text-slate-500">
                <span className="font-bold">{r.code}:</span> {r.mention}
              </p>
            ))}
          </div>
          <dl className="flex flex-col gap-0.5">
            {[
              ["Total ilíquido", totals.subtotal],
              ["Descontos", totals.discountTotal],
              ["Base tributável", totals.netTotal],
              ["IVA", totals.taxTotal],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between text-slate-500">
                <dt>{label}</dt>
                <dd className="tabular">{formatMoney(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <footer className={cn("relative flex flex-col gap-1 border-t border-slate-100 pt-2", !compact && "mt-auto")}>
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] font-bold uppercase text-slate-400">Total</span>
          <span className={cn("tabular font-bold text-blue-900", compact ? "text-xs" : "text-base")}>{formatMoney(totals.total)}</span>
        </div>
        {!compact && words && <p className="text-[10px] italic text-slate-500">{words}</p>}
        {!compact && draft.notes.trim() && <p className="mt-2 whitespace-pre-wrap text-slate-600">{draft.notes}</p>}
        {!compact && company.bankAccounts.length > 0 && (
          <div className="mt-2 flex flex-col gap-0.5 text-[10px] text-slate-500">
            <p className="font-bold uppercase tracking-wider text-slate-400">Dados bancários</p>
            {company.bankAccounts.map((b) => (
              <p key={`${b.kind}-${b.value}`} className="tabular">
                {b.kind === "other" ? b.label : BANK_ACCOUNT_KINDS.find((k) => k.id === b.kind)?.label}: {b.value}
              </p>
            ))}
          </div>
        )}
        {!compact && company.footer && <p className="mt-2 whitespace-pre-wrap text-[10px] text-slate-500">{company.footer}</p>}
        <p className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
          {data.state === "draft" ? `${DRAFT_MARK} · Não comunicado à AGT` : isProforma ? "Este documento não serve de factura" : ""}
        </p>
      </footer>
    </article>
  );
}
