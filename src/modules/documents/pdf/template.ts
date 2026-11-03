/**
 * Modelo A4 do PDF (React-PDF, aprovado a 03/11/2026). Mostra o mesmo que o papel do ecrã
 * (components/documents/document-paper.tsx) e nada calcula: os totais e os impostos chegam já
 * fixados (congelados na emissão; num rascunho, calculados pelo cálculo único da facturação).
 * Escrito com `createElement`, sem JSX, para os testes `node:test` o lerem tal como está.
 */
import { createElement as h, type ComponentType, type PropsWithChildren, type ReactElement } from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { InvoiceDraft } from "../../invoicing/domain/draft.ts";
import type { DocumentTotals } from "../../invoicing/domain/calculate.ts";
import type { TaxRate } from "../../invoicing/config/tax-rates.ts";
import { formatMoney, formatQuantity, parseDecimalInput } from "../../invoicing/domain/money.ts";
import { kwanzaAmountInWords } from "../../invoicing/domain/amount-in-words.ts";
import { getDocumentType, type DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import { PAYMENT_METHODS, formatDateIso } from "../../invoicing/config/commercial-terms.ts";
import { findExemptionReason } from "../../fiscal-engine/catalog/agt-exemption-reasons.ts";
import { BANK_ACCOUNT_KINDS } from "../../company/types.ts";
import type { CompanySnapshot } from "../stored.ts";

// A hifenização da biblioteca é a do inglês e parte mal as palavras portuguesas: fica desligada.
Font.registerHyphenationCallback((word) => [word]);

/** Muda sempre que o desenho do PDF mudar; fica guardada com cada original. */
export const PDF_TEMPLATE_VERSION = "a4-v1";

export type DocumentPdfData = {
  type: DocumentTypeCode;
  number: string | null;
  state: "draft" | "issued" | "cancelled";
  company: CompanySnapshot;
  draft: InvoiceDraft;
  totals: DocumentTotals;
  rates: readonly TaxRate[];
  /** Data e hora da emissão (metadados do ficheiro). */
  issuedAt?: string;
};

const DRAFT_MARK = "RASCUNHO · SEM VALOR FISCAL";

const ink = "#0f172a";
const muted = "#64748b";
const subtle = "#94a3b8";
const line = "#e2e8f0";
const primary = "#1d4ed8";

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 48, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 8.5, color: ink },
  watermark: {
    position: "absolute",
    top: 390,
    left: -120,
    right: -120,
    textAlign: "center",
    fontFamily: "Helvetica-Bold",
    fontSize: 40,
    transform: "rotate(-28deg)",
  },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: line, paddingBottom: 10, marginBottom: 12 },
  companyBlock: { flexDirection: "row", flexShrink: 1, gap: 8 },
  logo: { maxHeight: 48, maxWidth: 90, objectFit: "contain" },
  companyName: { fontFamily: "Helvetica-Bold", fontSize: 11, marginBottom: 2 },
  mutedText: { color: muted },
  docTitle: { fontFamily: "Helvetica-Bold", fontSize: 13, color: primary, textAlign: "right", textTransform: "uppercase" },
  docNumber: { fontFamily: "Helvetica-Bold", fontSize: 10, textAlign: "right", color: "#334155" },
  cancelled: { fontFamily: "Helvetica-Bold", fontSize: 8, color: "#b91c1c", textAlign: "right", textTransform: "uppercase" },
  box: { flexDirection: "row", justifyContent: "space-between", backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#f1f5f9", borderRadius: 6, padding: 8, marginBottom: 10 },
  label: { fontFamily: "Helvetica-Bold", fontSize: 6.5, color: subtle, textTransform: "uppercase", letterSpacing: 0.6 },
  bold: { fontFamily: "Helvetica-Bold" },
  metaRow: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginBottom: 2 },
  ref: { borderWidth: 1, borderColor: "#f1f5f9", borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8, marginBottom: 10, color: "#475569" },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: line, paddingVertical: 4 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#f1f5f9", paddingVertical: 4 },
  colCode: { width: "11%", paddingRight: 4 },
  colDesc: { width: "35%", paddingRight: 4 },
  colQty: { width: "11%", paddingRight: 4, textAlign: "right" },
  colPrice: { width: "14%", paddingRight: 4, textAlign: "right" },
  colDisc: { width: "7%", paddingRight: 4, textAlign: "right" },
  colTax: { width: "8%", paddingRight: 4, textAlign: "right" },
  colTotal: { width: "14%", textAlign: "right" },
  summary: { flexDirection: "row", gap: 16, marginTop: 12 },
  summaryLeft: { flex: 1 },
  summaryRight: { flex: 1 },
  sumRow: { flexDirection: "row", justifyContent: "space-between", color: muted, marginBottom: 2 },
  footer: { marginTop: 14, borderTopWidth: 1, borderTopColor: line, paddingTop: 8 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  total: { fontFamily: "Helvetica-Bold", fontSize: 13, color: "#1e3a8a" },
  small: { fontSize: 7.5, color: muted },
  legal: { fontFamily: "Helvetica-Bold", fontSize: 6.5, color: subtle, textTransform: "uppercase", letterSpacing: 0.6, marginTop: 6 },
  pageNumber: { position: "absolute", bottom: 22, left: 40, right: 40, fontSize: 6.5, color: subtle, textAlign: "right" },
});

/** Estilo aceite pelos elementos do PDF (objecto ou lista de objectos). */
type PdfStyle = object | (object | undefined)[] | undefined;

/** O tipo publicado de `Text` junta-o ao `<Text>` de SVG; aqui usa-se só o de texto. */
const PdfText = Text as unknown as ComponentType<
  PropsWithChildren<{ style?: PdfStyle; fixed?: boolean; render?: (p: { pageNumber: number; totalPages: number }) => string }>
>;

function text(style: PdfStyle, value: string): ReactElement {
  return h(PdfText, { style }, value);
}

function companyLines(c: CompanySnapshot): string[] {
  return [
    [c.address, c.municipality, c.province].filter(Boolean).join(", "),
    [c.phone && `Telefone: ${c.phone}`, c.email && `Email: ${c.email}`].filter(Boolean).join(" · "),
    c.website ?? "",
  ].filter(Boolean);
}

/** Árvore React-PDF do documento A4. */
export function documentPdfElement(data: DocumentPdfData): ReactElement {
  const { draft, totals, company } = data;
  const type = getDocumentType(data.type);
  const method = PAYMENT_METHODS.find((m) => m.id === draft.paymentMethodId)?.label;
  const visible = draft.lines.filter((l) => l.description.trim() || l.unitPrice.trim());
  const rateById = new Map(data.rates.map((r) => [r.id, r]));
  const exemptions = [...new Set(visible.map((l) => (rateById.get(l.taxRateId)?.requiresExemptionReason ? l.exemptionCode : null)).filter(Boolean))]
    .map((code) => findExemptionReason(code))
    .filter((r) => r !== undefined);
  const watermark = data.state === "draft" ? DRAFT_MARK : data.state === "cancelled" ? "ANULADA" : null;
  const words = kwanzaAmountInWords(totals.total);
  const title = `${type.label}${data.number ? ` ${data.number}` : ""}`;
  const legal = data.state === "draft" ? `${DRAFT_MARK} · Não comunicado à AGT` : data.type === "proforma" ? "Este documento não serve de factura" : "";

  const header = h(
    View,
    { style: s.header },
    h(
      View,
      { style: s.companyBlock },
      company.logoDataUrl ? h(Image, { style: s.logo, src: company.logoDataUrl }) : null,
      h(
        View,
        null,
        text(s.companyName, company.name || "Nome da empresa por preencher"),
        text(s.mutedText, company.taxId ? `NIF ${company.taxId}` : "NIF por preencher"),
        ...companyLines(company).map((l) => text(s.mutedText, l)),
      ),
    ),
    h(
      View,
      null,
      text(s.docTitle, type.label),
      text(s.docNumber, data.number ?? "Número atribuído na emissão"),
      data.state === "cancelled" ? text(s.cancelled, "Anulada") : null,
    ),
  );

  const meta: [string, string][] = [["Data", formatDateIso(draft.issueDate)]];
  if (data.type !== "credit_note") meta.push([type.hasValidity ? "Válido até" : "Vencimento", formatDateIso(draft.dueDate)]);
  if (method) meta.push(["Pagamento", method]);
  const customer = draft.customer;
  const parties = h(
    View,
    { style: s.box },
    h(
      View,
      { style: { flex: 1 } },
      text(s.label, "Exmo.(s) Sr.(s)"),
      text(s.bold, customer?.name || "Cliente por escolher"),
      text(s.mutedText, customer?.taxId ? `NIF ${customer.taxId}` : "Consumidor final"),
      customer?.address
        ? text(s.mutedText, [customer.address, customer.municipality, customer.province, customer.country].filter(Boolean).join(", "))
        : null,
    ),
    h(
      View,
      null,
      ...meta.map(([label, value]) => h(View, { key: label, style: s.metaRow }, text(s.label, label), text(s.bold, value))),
    ),
  );

  const reference =
    draft.origin || draft.period
      ? h(
          View,
          { style: s.ref },
          draft.origin
            ? text(
                undefined,
                `${data.type === "credit_note" && draft.origin.mention ? `${draft.origin.mention.toUpperCase()} · ` : ""}Referente à ${draft.origin.number} de ${formatDateIso(draft.origin.issueDate)}${draft.origin.reason.trim() ? `. Motivo: ${draft.origin.reason.trim()}` : ""}`,
              )
            : null,
          draft.period ? text(undefined, `Período: ${formatDateIso(draft.period.start)} a ${formatDateIso(draft.period.end)}`) : null,
        )
      : null;

  const head = h(
    View,
    { style: s.th, fixed: true },
    text([s.label, s.colCode], "Código"),
    text([s.label, s.colDesc], "Descrição"),
    text([s.label, s.colQty], "Qtd."),
    text([s.label, s.colPrice], "Preço"),
    text([s.label, s.colDisc], "Desc."),
    text([s.label, s.colTax], "IVA"),
    text([s.label, s.colTotal], "Total"),
  );
  const rows = visible.length
    ? visible.map((l) => {
        const i = draft.lines.indexOf(l);
        const qty = parseDecimalInput(l.quantity);
        const price = parseDecimalInput(l.unitPrice);
        const rate = rateById.get(l.taxRateId);
        return h(
          View,
          { key: l.key, style: s.tr, wrap: false },
          text([s.colCode, s.mutedText], l.code || "·"),
          h(
            View,
            { style: s.colDesc },
            text(undefined, l.description || "(sem descrição)"),
            l.operationDate ? text(s.small, `Operação: ${formatDateIso(l.operationDate)}`) : null,
          ),
          text(s.colQty, qty ? `${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}` : "·"),
          text(s.colPrice, price ? formatMoney(price) : "·"),
          text(s.colDisc, `${parseDecimalInput(l.discountPercent || "0") ?? "0"}%`),
          text(s.colTax, `${rate ? `${rate.ratePercent}%` : "·"}${rate?.requiresExemptionReason && l.exemptionCode ? ` ${l.exemptionCode}` : ""}`),
          text([s.colTotal, s.bold], formatMoney(totals.lines[i]?.base ?? "0")),
        );
      })
    : [h(View, { key: "empty", style: s.tr }, text(s.mutedText, "Sem linhas preenchidas."))];

  const summary = h(
    View,
    { style: s.summary, wrap: false },
    h(
      View,
      { style: s.summaryLeft },
      totals.taxes.length
        ? h(
            View,
            null,
            h(View, { style: s.th }, text([s.label, { flex: 2 }], "Imposto"), text([s.label, { flex: 1, textAlign: "right" }], "Incidência"), text([s.label, { flex: 1, textAlign: "right" }], "Valor")),
            ...totals.taxes.map((t) =>
              h(
                View,
                { key: t.taxRateId, style: { flexDirection: "row", paddingVertical: 2, color: "#475569" } },
                text({ flex: 2 }, t.label),
                text({ flex: 1, textAlign: "right" }, formatMoney(t.base)),
                text({ flex: 1, textAlign: "right" }, formatMoney(t.tax)),
              ),
            ),
          )
        : null,
      ...exemptions.map((r) => text([s.small, { marginTop: 3 }], `${r.code}: ${r.mention}`)),
    ),
    h(
      View,
      { style: s.summaryRight },
      ...(
        [
          ["Total ilíquido", totals.subtotal],
          ["Descontos", totals.discountTotal],
          ["Base tributável", totals.netTotal],
          ["IVA", totals.taxTotal],
        ] as const
      ).map(([label, value]) => h(View, { key: label, style: s.sumRow }, text(undefined, label), text(undefined, formatMoney(value)))),
    ),
  );

  const footer = h(
    View,
    { style: s.footer, wrap: false },
    h(View, { style: s.totalRow }, text(s.label, "Total"), text(s.total, formatMoney(totals.total))),
    words ? text([s.small, { fontFamily: "Helvetica-Oblique", marginTop: 2 }], words) : null,
    draft.notes.trim() ? text({ marginTop: 6, color: "#475569" }, draft.notes) : null,
    company.bankAccounts.length
      ? h(
          View,
          { style: { marginTop: 6 } },
          text(s.label, "Dados bancários"),
          ...company.bankAccounts.map((b) =>
            text(s.small, `${b.kind === "other" ? b.label : BANK_ACCOUNT_KINDS.find((k) => k.id === b.kind)?.label}: ${b.value}`),
          ),
        )
      : null,
    company.footer ? text([s.small, { marginTop: 6 }], company.footer) : null,
    legal ? text(s.legal, legal) : null,
  );

  return h(
    Document,
    {
      title,
      author: company.name || undefined,
      subject: title,
      creator: "VN INVOICE",
      producer: "VN INVOICE",
      language: "pt-AO",
      creationDate: data.issuedAt ? new Date(data.issuedAt) : undefined,
    },
    h(
      Page,
      { size: "A4", style: s.page },
      watermark ? text([s.watermark, { color: data.state === "cancelled" ? "#fde2e2" : "#eef1f5" }], watermark) : null,
      header,
      parties,
      reference,
      head,
      ...rows,
      summary,
      footer,
      h(PdfText, {
        style: s.pageNumber,
        fixed: true,
        render: ({ pageNumber, totalPages }) => `${title} · Página ${pageNumber} de ${totalPages}`,
      }),
    ),
  );
}

// ------------------------------------------------------------------------------------------------
// Recibo
// ------------------------------------------------------------------------------------------------

/** Versão do desenho do recibo; fica guardada com cada original. */
export const RECEIPT_TEMPLATE_VERSION = "a4-recibo-v1";

/** Um documento pago pelo recibo, com o total e o IVA tal como ficaram nesse documento. */
export type ReceiptPdfRow = { number: string; issueDate: string | null; total: string | null; taxTotal: string | null; amount: string };

export type ReceiptPdfData = {
  number: string | null;
  state: "draft" | "issued" | "cancelled";
  company: CompanySnapshot;
  customer: { name: string; taxId: string; address?: string; municipality?: string; province?: string; country?: string } | null;
  issueDate: string;
  mechanism: string;
  rows: readonly ReceiptPdfRow[];
  /** Soma das imputações (os mesmos valores do recibo no ecrã). */
  total: string;
  notes: string;
  issuedAt?: string;
};

/**
 * Árvore React-PDF do recibo em A4, igual ao papel do ecrã (components/documents/receipt-paper.tsx):
 * não recalcula impostos, mostra os de cada documento pago. Retenções, IVA cativo e Selo ainda não
 * são tratados (P-LEG-05, P-LEG-08).
 */
export function receiptPdfElement(data: ReceiptPdfData): ReactElement {
  const { company, customer } = data;
  const watermark = data.state === "draft" ? DRAFT_MARK : data.state === "cancelled" ? "ANULADO" : null;
  const title = `Recibo${data.number ? ` ${data.number}` : ""}`;
  const words = kwanzaAmountInWords(data.total);
  const col = { doc: { width: "28%", paddingRight: 4 }, date: { width: "16%", paddingRight: 4 }, num: { width: "18%", paddingRight: 4, textAlign: "right" as const } };

  const header = h(
    View,
    { style: s.header },
    h(
      View,
      { style: s.companyBlock },
      company.logoDataUrl ? h(Image, { style: s.logo, src: company.logoDataUrl }) : null,
      h(
        View,
        null,
        text(s.companyName, company.name || "Nome da empresa por preencher"),
        text(s.mutedText, company.taxId ? `NIF ${company.taxId}` : "NIF por preencher"),
        ...companyLines(company).map((l) => text(s.mutedText, l)),
      ),
    ),
    h(
      View,
      null,
      text(s.docTitle, "Recibo"),
      text(s.docNumber, data.number ?? "Número atribuído na emissão"),
      data.state === "cancelled" ? text(s.cancelled, "Anulado") : null,
    ),
  );

  const parties = h(
    View,
    { style: s.box },
    h(
      View,
      { style: { flex: 1 } },
      text(s.label, "Recebemos de"),
      text(s.bold, customer?.name || "Cliente por escolher"),
      text(s.mutedText, customer?.taxId ? `NIF ${customer.taxId}` : "Consumidor final"),
      customer?.address
        ? text(s.mutedText, [customer.address, customer.municipality, customer.province, customer.country].filter(Boolean).join(", "))
        : null,
    ),
    h(
      View,
      null,
      h(View, { style: s.metaRow }, text(s.label, "Data"), text(s.bold, formatDateIso(data.issueDate))),
      h(View, { style: s.metaRow }, text(s.label, "Meio"), text(s.bold, data.mechanism || "·")),
    ),
  );

  const head = h(
    View,
    { style: s.th, fixed: true },
    text([s.label, col.doc], "Documento"),
    text([s.label, col.date], "Data"),
    text([s.label, col.num], "Total"),
    text([s.label, col.num], "IVA"),
    text([s.label, col.num, { paddingRight: 0 }], "Pago"),
  );
  const rows = data.rows.length
    ? data.rows.map((r) =>
        h(
          View,
          { key: r.number, style: s.tr, wrap: false },
          text([col.doc, s.bold], r.number),
          text(col.date, r.issueDate ? formatDateIso(r.issueDate) : "·"),
          text(col.num, r.total ? formatMoney(r.total) : "·"),
          text(col.num, r.taxTotal ? formatMoney(r.taxTotal) : "·"),
          text([col.num, s.bold, { paddingRight: 0 }], formatMoney(r.amount)),
        ),
      )
    : [h(View, { key: "empty", style: s.tr }, text(s.mutedText, "Sem documentos imputados."))];

  const footer = h(
    View,
    { style: s.footer, wrap: false },
    h(View, { style: s.totalRow }, text(s.label, "Total recebido"), text(s.total, formatMoney(data.total))),
    words ? text([s.small, { fontFamily: "Helvetica-Oblique", marginTop: 2 }], words) : null,
    data.notes.trim() ? text({ marginTop: 6, color: "#475569" }, data.notes) : null,
    company.footer ? text([s.small, { marginTop: 6 }], company.footer) : null,
    data.state === "draft" ? text(s.legal, `${DRAFT_MARK} · Não comunicado à AGT`) : null,
  );

  return h(
    Document,
    {
      title,
      author: company.name || undefined,
      subject: title,
      creator: "VN INVOICE",
      producer: "VN INVOICE",
      language: "pt-AO",
      creationDate: data.issuedAt ? new Date(data.issuedAt) : undefined,
    },
    h(
      Page,
      { size: "A4", style: s.page },
      watermark ? text([s.watermark, { color: data.state === "cancelled" ? "#fde2e2" : "#eef1f5" }], watermark) : null,
      header,
      parties,
      head,
      ...rows,
      footer,
      h(PdfText, {
        style: s.pageNumber,
        fixed: true,
        render: ({ pageNumber, totalPages }) => `${title} · Página ${pageNumber} de ${totalPages}`,
      }),
    ),
  );
}
