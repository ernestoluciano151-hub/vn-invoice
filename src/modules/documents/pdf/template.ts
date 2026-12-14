/**
 * Modelo A4 do PDF (React-PDF). Desenho «Eco-Suave Corporativa», proposta 3, aprovado pelo responsável a
 * 03/12/2026 (antes: «a4-v1», de 03/11/2026). Mostra o mesmo que o papel do ecrã
 * (components/documents/document-paper.tsx) e nada calcula: os totais e os impostos chegam já fixados
 * (congelados na emissão; num rascunho, calculados pelo cálculo único da facturação). Cores e letras em
 * src/lib/design/document-tokens.ts. Escrito com `createElement`, sem JSX, para os testes `node:test` o lerem.
 *
 * Os originais já emitidos não mudam: cada um fica com o PDF e a versão do desenho da sua emissão.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h, type ComponentType, type PropsWithChildren, type ReactElement } from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { InvoiceDraft } from "../../invoicing/domain/draft.ts";
import type { DocumentTotals } from "../../invoicing/domain/calculate.ts";
import type { TaxRate } from "../../invoicing/config/tax-rates.ts";
import { formatMoney, formatQuantity, parseDecimalInput } from "../../invoicing/domain/money.ts";
import { kwanzaAmountInWords } from "../../invoicing/domain/amount-in-words.ts";
import { getDocumentType, type DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import { PAYMENT_METHODS, formatDateIso, formatDateTimeLuanda } from "../../invoicing/config/commercial-terms.ts";
import { findExemptionReason } from "../../fiscal-engine/catalog/agt-exemption-reasons.ts";
import { BANK_ACCOUNT_KINDS } from "../../company/types.ts";
import { DOC_COLORS as C, DOC_FONT_FAMILY, DOC_FONT_FILES, DOC_RADIUS as R } from "../../../lib/design/document-tokens.ts";
import type { CompanySnapshot } from "../stored.ts";
import { AGT_QR_SPEC } from "../../agt/mapping/qr-code.ts";

// A hifenização da biblioteca é a do inglês e parte mal as palavras portuguesas: fica desligada.
Font.registerHyphenationCallback((word) => [word]);

// Plus Jakarta Sans (OFL 1.1), em public/ para entrar na imagem Docker. O servidor corre na pasta da aplicação.
const FONT_DIR = join(process.cwd(), "public", "fonts", "plus-jakarta-sans");
Font.register({
  family: DOC_FONT_FAMILY,
  fonts: [
    { src: join(FONT_DIR, DOC_FONT_FILES.regular), fontWeight: 400 },
    { src: join(FONT_DIR, DOC_FONT_FILES.semibold), fontWeight: 600 },
    { src: join(FONT_DIR, DOC_FONT_FILES.bold), fontWeight: 700 },
    { src: join(FONT_DIR, DOC_FONT_FILES.italic), fontWeight: 400, fontStyle: "italic" },
  ],
});

/** Muda sempre que o desenho do PDF mudar; fica guardada com cada original. */
export const PDF_TEMPLATE_VERSION = "a4-v2";

/** Lado do QR da AGT no papel (pt) e do logótipo por cima (AGT_QR_SPEC.logoSideFraction). */
const QR_SIDE = 76;
const QR_LOGO_SIDE = Math.round(QR_SIDE * AGT_QR_SPEC.logoSideFraction * 10) / 10;

/**
 * Marcas da AGT no documento. O QR existe nos documentos com número da AGT (hoje só em homologação, desde a
 * emissão: decisão de 14/12/2026, `agt/mapping/qr-code.ts`). A frase do software validado continua vazia: o
 * VN INVOICE não está validado pela AGT; quando estiver, chega da configuração, nunca escrita no código.
 */
export type FiscalMarks = {
  /** QR da AGT do documento, já em imagem (data URL PNG). */
  agtQrDataUrl?: string;
  /** Logótipo da AGT, por cima do centro do QR (abaixo de 20% da imagem). */
  agtQrLogoDataUrl?: string | null;
  /** Frase do software validado com o excerto da assinatura, tal como a configuração a der. */
  softwareCertificationText?: string;
};

export type DocumentPdfData = {
  type: DocumentTypeCode;
  number: string | null;
  state: "draft" | "issued" | "cancelled";
  company: CompanySnapshot;
  draft: InvoiceDraft;
  totals: DocumentTotals;
  rates: readonly TaxRate[];
  /** Data e hora da emissão (no papel e nos metadados do ficheiro). */
  issuedAt?: string;
  fiscalMarks?: FiscalMarks;
};

const DRAFT_MARK = "RASCUNHO · SEM VALOR FISCAL";

const CURRENCY_LABEL: Record<string, string> = { AOA: "Kwanza (Kz)" };

/** Opções OpenType passadas ao fontkit (objecto: desliga umas, liga outras). */
const PDF_FONT_FEATURES = { liga: false, clig: false, tnum: true } as unknown as string[];

const s = StyleSheet.create({
  // Sem `lineHeight` na página: com ela, o React-PDF 4.9 deixa de desenhar o rodapé fixo (ensaiado a 03/12/2026).
  // Sem ligaduras («fi» copiava-se como «f») e com algarismos tabulares, para as colunas de valores alinharem.
  page: { paddingTop: 34, paddingBottom: 58, paddingHorizontal: 36, fontFamily: DOC_FONT_FAMILY, fontSize: 8.5, color: C.ink, fontFeatureSettings: PDF_FONT_FEATURES },
  watermark: {
    position: "absolute",
    top: 390,
    left: -120,
    right: -120,
    textAlign: "center",
    fontFamily: DOC_FONT_FAMILY,
    fontWeight: 700,
    fontSize: 40,
    transform: "rotate(-28deg)",
  },
  header: { flexDirection: "row", gap: 18, marginBottom: 14 },
  headerLeft: { flex: 7 },
  headerRight: { flex: 5, alignItems: "flex-end", gap: 8 },
  logo: { maxHeight: 52, maxWidth: 160, objectFit: "contain", marginBottom: 8 },
  companyName: { fontWeight: 700, fontSize: 12, textTransform: "uppercase", marginBottom: 3 },
  companyLine: { fontSize: 7.5, color: C.muted, lineHeight: 1.4 },
  companyTax: { fontSize: 7.5, fontWeight: 600, marginTop: 3 },
  qrBox: { padding: 5, backgroundColor: C.panel, borderWidth: 0.75, borderColor: C.line, borderRadius: R, alignItems: "center" },
  qr: { width: QR_SIDE, height: QR_SIDE },
  qrLogo: { position: "absolute", width: QR_LOGO_SIDE, height: QR_LOGO_SIDE, left: (QR_SIDE - QR_LOGO_SIDE) / 2, top: (QR_SIDE - QR_LOGO_SIDE) / 2, objectFit: "contain" },
  customerBox: { alignSelf: "stretch", backgroundColor: C.panel, borderWidth: 0.75, borderColor: C.line, borderRadius: R, paddingVertical: 8, paddingHorizontal: 10 },
  customerName: { fontWeight: 600, fontSize: 10, marginTop: 2 },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 8 },
  titleBlock: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontWeight: 700, fontSize: 16 },
  titleNote: { fontSize: 7.5, color: C.subtle },
  cancelledTag: { fontSize: 7, fontWeight: 700, color: C.danger, borderWidth: 0.75, borderColor: C.danger, borderRadius: R, paddingVertical: 1.5, paddingHorizontal: 5, textTransform: "uppercase" },
  rule: { height: 2, backgroundColor: C.lineStrong, borderRadius: 1, marginBottom: 10 },
  label: { fontSize: 6.5, fontWeight: 600, color: C.subtle, textTransform: "uppercase", letterSpacing: 0.5 },
  panel: { backgroundColor: C.panel, borderWidth: 0.75, borderColor: C.line, borderRadius: R, marginBottom: 8 },
  panelBody: { paddingVertical: 6, paddingHorizontal: 8 },
  metaHead: { flexDirection: "row", backgroundColor: C.panelStrong, borderTopLeftRadius: R, borderTopRightRadius: R },
  metaRow: { flexDirection: "row" },
  metaCell: { flex: 1, paddingVertical: 4, paddingHorizontal: 8 },
  muted: { color: C.muted },
  semibold: { fontWeight: 600 },
  th: { flexDirection: "row", backgroundColor: C.panelStrong, borderBottomWidth: 1.5, borderBottomColor: C.accent, paddingVertical: 5, paddingHorizontal: 6 },
  thText: { fontSize: 6.5, fontWeight: 700, color: C.ink, textTransform: "uppercase", letterSpacing: 0.5 },
  tr: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: C.line, paddingVertical: 5, paddingHorizontal: 6 },
  colCode: { width: "11%", paddingRight: 4 },
  colDesc: { width: "33%", paddingRight: 4 },
  colPrice: { width: "15%", paddingRight: 4, textAlign: "right" },
  colQty: { width: "10%", paddingRight: 4, textAlign: "right" },
  colTax: { width: "9%", paddingRight: 4, textAlign: "right" },
  colDisc: { width: "8%", paddingRight: 4, textAlign: "right" },
  colTotal: { width: "14%", textAlign: "right" },
  small: { fontSize: 7, color: C.subtle },
  code: { fontSize: 6, color: C.subtle },
  bottom: { flexDirection: "row", gap: 16, marginTop: 12 },
  bottomLeft: { flex: 7 },
  bottomRight: { flex: 5 },
  taxRow: { flexDirection: "row", paddingVertical: 3, paddingHorizontal: 8, color: C.muted },
  sumRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2.5 },
  totalBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: C.panelStrong,
    borderLeftWidth: 3,
    borderLeftColor: C.accent,
    borderRadius: R,
    paddingVertical: 7,
    paddingHorizontal: 9,
    marginTop: 6,
  },
  totalLabel: { fontSize: 8, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.6 },
  totalValue: { fontSize: 14, fontWeight: 700 },
  words: { fontSize: 7.5, fontStyle: "italic", color: C.muted, textAlign: "right", marginTop: 4 },
  closing: { marginTop: 10 },
  legal: { fontSize: 6.5, fontWeight: 600, color: C.faint, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 6 },
  pageFooter: { position: "absolute", bottom: 22, left: 36, right: 36, borderTopWidth: 0.75, borderTopColor: C.line, paddingTop: 6 },
  pageFooterRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { flexDirection: "row", alignItems: "center", gap: 4 },
  brandIcon: { width: 9, height: 9 },
  footerText: { fontSize: 6.5, color: C.faint },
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

/** Ícone do VN INVOICE no rodapé (ficheiro do próprio produto), em data URL. Sem ficheiro, o rodapé fica só com o nome. */
let brandIcon: string | null | undefined;
function brandIconDataUrl(): string | null {
  if (brandIcon === undefined) {
    try {
      brandIcon = `data:image/png;base64,${readFileSync(join(process.cwd(), "public", "brand", "vn-invoice-icon.png")).toString("base64")}`;
    } catch {
      brandIcon = null;
    }
  }
  return brandIcon;
}

function companyLines(c: CompanySnapshot): string[] {
  return [
    [c.address, c.municipality, c.province].filter(Boolean).join(", "),
    c.phone ? `Tel.: ${c.phone}` : "",
    c.email ? `Email: ${c.email}` : "",
    c.website ?? "",
  ].filter(Boolean);
}

function customerAddress(c: { address?: string; municipality?: string; province?: string; country?: string } | null | undefined): string {
  return c?.address ? [c.address, c.municipality, c.province, c.country].filter(Boolean).join(", ") : "";
}

/** Cabeçalho: emitente à esquerda; QR da AGT (documentos com número da AGT) e destinatário à direita. */
function headerBlock(company: CompanySnapshot, customer: { label: string; name: string; address: string }, marks: FiscalMarks | undefined): ReactElement {
  return h(
    View,
    { style: s.header },
    h(
      View,
      { style: s.headerLeft },
      company.logoDataUrl ? h(Image, { style: s.logo, src: company.logoDataUrl }) : null,
      text(s.companyName, company.name || "Nome da empresa por preencher"),
      ...companyLines(company).map((l) => text(s.companyLine, l)),
      text(s.companyTax, company.taxId ? `Contribuinte: ${company.taxId}` : "Contribuinte por preencher"),
    ),
    h(
      View,
      { style: s.headerRight },
      marks?.agtQrDataUrl
        ? h(
            View,
            { style: s.qrBox },
            h(
              View,
              { style: s.qr },
              h(Image, { style: s.qr, src: marks.agtQrDataUrl }),
              marks.agtQrLogoDataUrl ? h(Image, { style: s.qrLogo, src: marks.agtQrLogoDataUrl }) : null,
            ),
          )
        : null,
      h(
        View,
        { style: s.customerBox },
        text(s.label, customer.label),
        text(s.customerName, customer.name),
        customer.address ? text([s.companyLine, { marginTop: 2 }], customer.address) : null,
      ),
    ),
  );
}

function titleBlock(title: string, number: string | null, state: DocumentPdfData["state"], currency: string, cancelledLabel: string): ReactElement[] {
  return [
    h(
      View,
      { key: "title", style: s.titleRow },
      h(
        View,
        { style: s.titleBlock },
        text(s.title, number ? `${title} n.º ${number}` : title),
        number ? null : text(s.titleNote, "Número atribuído na emissão"),
        state === "cancelled" ? text(s.cancelledTag, cancelledLabel) : null,
      ),
      text(s.label, `Moeda: ${CURRENCY_LABEL[currency] ?? currency}`),
    ),
    h(View, { key: "rule", style: s.rule }),
  ];
}

/** Quadro de datas e referências, numa linha de rótulos e outra de valores. */
function metaTable(cells: readonly [string, string][]): ReactElement {
  return h(
    View,
    { style: s.panel },
    h(View, { style: s.metaHead }, ...cells.map(([label]) => h(View, { key: label, style: s.metaCell }, text(s.label, label)))),
    h(View, { style: s.metaRow }, ...cells.map(([label, value]) => h(View, { key: label, style: s.metaCell }, text(undefined, value)))),
  );
}

function notesPanel(label: string, lines: readonly string[]): ReactElement | null {
  const shown = lines.filter((l) => l.trim());
  if (!shown.length) return null;
  return h(View, { style: [s.panel, s.panelBody] }, text([s.label, { marginBottom: 2 }], label), ...shown.map((l) => text(s.muted, l)));
}

function totalBox(label: string, value: string, words: string | null): ReactElement[] {
  return [
    h(View, { key: "total", style: s.totalBox }, text(s.totalLabel, label), text(s.totalValue, formatMoney(value))),
    ...(words ? [text(s.words, words)] : []),
  ];
}

/** Rodapé fixo de cada página: marca do produto, documento, página; e a frase do software validado, se existir. */
function pageFooter(title: string, marks: FiscalMarks | undefined): ReactElement {
  const icon = brandIconDataUrl();
  return h(
    View,
    { style: s.pageFooter, fixed: true },
    marks?.softwareCertificationText ? text([s.footerText, { marginBottom: 3 }], marks.softwareCertificationText) : null,
    h(
      View,
      { style: s.pageFooterRow },
      h(View, { style: s.brand }, icon ? h(Image, { style: s.brandIcon, src: icon }) : null, text(s.footerText, `VN INVOICE · ${title}`)),
      h(PdfText, { style: s.footerText, render: ({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}` }),
    ),
  );
}

function watermarkText(state: DocumentPdfData["state"], cancelledMark: string): ReactElement | null {
  if (state === "issued") return null;
  return text([s.watermark, { color: state === "cancelled" ? C.watermarkCancelled : C.watermarkDraft }], state === "draft" ? DRAFT_MARK : cancelledMark);
}

function pdfDocument(title: string, company: CompanySnapshot, issuedAt: string | undefined, page: ReactElement): ReactElement {
  return h(
    Document,
    {
      title,
      author: company.name || undefined,
      subject: title,
      creator: "VN INVOICE",
      producer: "VN INVOICE",
      language: "pt-AO",
      creationDate: issuedAt ? new Date(issuedAt) : undefined,
    },
    page,
  );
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
  const words = kwanzaAmountInWords(totals.total);
  const title = `${type.label}${data.number ? ` ${data.number}` : ""}`;
  const legal = data.state === "draft" ? `${DRAFT_MARK} · Não comunicado à AGT` : data.type === "proforma" ? "Este documento não serve de factura" : "";
  const customer = draft.customer;

  const meta: [string, string][] = [["Data do documento", formatDateIso(draft.issueDate)]];
  if (data.type !== "credit_note") meta.push([type.hasValidity ? "Válido até" : "Vencimento", formatDateIso(draft.dueDate)]);
  meta.push(["Emissão", data.issuedAt && data.state !== "draft" ? formatDateTimeLuanda(data.issuedAt) : "·"]);
  meta.push(["Contribuinte", customer?.taxId || "Consumidor final"]);
  if (method) meta.push(["Pagamento", method]);

  const reference = notesPanel("Referência", [
    draft.origin
      ? `${data.type === "credit_note" && draft.origin.mention ? `${draft.origin.mention.toUpperCase()} · ` : ""}Referente à ${draft.origin.number} de ${formatDateIso(draft.origin.issueDate)}${draft.origin.reason.trim() ? `. Motivo: ${draft.origin.reason.trim()}` : ""}`
      : "",
    draft.period ? `Período: ${formatDateIso(draft.period.start)} a ${formatDateIso(draft.period.end)}` : "",
  ]);

  const head = h(
    View,
    { style: s.th, fixed: true },
    text([s.thText, s.colCode], "Código"),
    text([s.thText, s.colDesc], "Descrição"),
    text([s.thText, s.colPrice], "Preço unit."),
    text([s.thText, s.colQty], "Qtd."),
    text([s.thText, s.colTax], "IVA %"),
    text([s.thText, s.colDisc], "Desc. %"),
    text([s.thText, s.colTotal], "Total"),
  );
  const rows = visible.length
    ? visible.map((l) => {
        const i = draft.lines.indexOf(l);
        const qty = parseDecimalInput(l.quantity);
        const price = parseDecimalInput(l.unitPrice);
        const rate = rateById.get(l.taxRateId);
        const exemption = rate?.requiresExemptionReason && l.exemptionCode ? l.exemptionCode : null;
        return h(
          View,
          { key: l.key, style: s.tr, wrap: false },
          text([s.colCode, s.muted], l.code || "·"),
          h(
            View,
            { style: s.colDesc },
            text(undefined, l.description || "(sem descrição)"),
            l.operationDate ? text(s.small, `Operação: ${formatDateIso(l.operationDate)}`) : null,
          ),
          text(s.colPrice, price ? formatMoney(price) : "·"),
          text(s.colQty, qty ? `${formatQuantity(qty)}${l.unit ? ` ${l.unit}` : ""}` : "·"),
          h(PdfText, { style: s.colTax }, rate ? `${rate.ratePercent}` : "·", exemption ? h(PdfText, { style: s.code }, ` ${exemption}`) : null),
          text(s.colDisc, `${parseDecimalInput(l.discountPercent || "0") ?? "0"}`),
          text([s.colTotal, s.semibold], formatMoney(totals.lines[i]?.base ?? "0")),
        );
      })
    : [h(View, { key: "empty", style: s.tr }, text(s.muted, "Sem linhas preenchidas."))];

  const bankLines = company.bankAccounts.map((b) => `${b.kind === "other" ? b.label : BANK_ACCOUNT_KINDS.find((k) => k.id === b.kind)?.label}: ${b.value}`);

  const bottom = h(
    View,
    { style: s.bottom, wrap: false },
    h(
      View,
      { style: s.bottomLeft },
      totals.taxes.length
        ? h(
            View,
            { style: s.panel },
            h(
              View,
              { style: s.metaHead },
              text([s.label, s.metaCell, { flex: 2 }], "Imposto"),
              text([s.label, s.metaCell, { textAlign: "right" }], "Incidência"),
              text([s.label, s.metaCell, { textAlign: "right" }], "Valor"),
            ),
            ...totals.taxes.map((t) =>
              h(
                View,
                { key: t.taxRateId, style: s.taxRow },
                text({ flex: 2 }, t.label),
                text({ flex: 1, textAlign: "right" }, formatMoney(t.base)),
                text({ flex: 1, textAlign: "right" }, formatMoney(t.tax)),
              ),
            ),
          )
        : null,
      exemptions.length ? notesPanel("Motivo de isenção", exemptions.map((r) => `${r.code}: ${r.mention}`)) : null,
      bankLines.length ? notesPanel("Dados bancários", bankLines) : null,
    ),
    h(
      View,
      { style: s.bottomRight },
      h(
        View,
        { style: [s.panel, s.panelBody, { marginBottom: 0 }] },
        text([s.label, { marginBottom: 4 }], "Sumário"),
        ...(
          [
            ["Total ilíquido", totals.subtotal],
            ["Descontos", totals.discountTotal],
            ["Base tributável", totals.netTotal],
            ["Total de impostos", totals.taxTotal],
          ] as const
        ).map(([label, value]) => h(View, { key: label, style: s.sumRow }, text(s.muted, label), text(undefined, formatMoney(value)))),
        ...totalBox("Total", totals.total, words),
      ),
    ),
  );

  const closing = h(
    View,
    { style: s.closing, wrap: false },
    company.footer ? text(s.small, company.footer) : null,
    legal ? text(s.legal, legal) : null,
  );

  return pdfDocument(
    title,
    company,
    data.issuedAt,
    h(
      Page,
      { size: "A4", style: s.page },
      watermarkText(data.state, "ANULADA"),
      headerBlock(company, { label: "Exmo.(s) Sr.(s)", name: customer?.name || "Cliente por escolher", address: customerAddress(customer) }, data.fiscalMarks),
      ...titleBlock(type.label, data.number, data.state, draft.currency, "Anulada"),
      metaTable(meta),
      reference,
      notesPanel("Observações", [draft.notes]),
      head,
      ...rows,
      bottom,
      closing,
      pageFooter(title, data.fiscalMarks),
    ),
  );
}

// ------------------------------------------------------------------------------------------------
// Recibo
// ------------------------------------------------------------------------------------------------

/** Versão do desenho do recibo; fica guardada com cada original. */
export const RECEIPT_TEMPLATE_VERSION = "a4-recibo-v2";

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
  fiscalMarks?: FiscalMarks;
};

/**
 * Árvore React-PDF do recibo em A4, igual ao papel do ecrã (components/documents/receipt-paper.tsx):
 * não recalcula impostos, mostra os de cada documento pago. Retenções, IVA cativo e Selo ainda não
 * são tratados (P-LEG-05, P-LEG-08).
 */
export function receiptPdfElement(data: ReceiptPdfData): ReactElement {
  const { company, customer } = data;
  const title = `Recibo${data.number ? ` ${data.number}` : ""}`;
  const words = kwanzaAmountInWords(data.total);
  const col = {
    doc: { width: "28%", paddingRight: 4 },
    date: { width: "16%", paddingRight: 4 },
    num: { width: "18%", paddingRight: 4, textAlign: "right" as const },
    last: { width: "20%", textAlign: "right" as const },
  };

  const meta: [string, string][] = [
    ["Data do recibo", formatDateIso(data.issueDate)],
    ["Emissão", data.issuedAt && data.state !== "draft" ? formatDateTimeLuanda(data.issuedAt) : "·"],
    ["Contribuinte", customer?.taxId || "Consumidor final"],
    ["Meio de pagamento", data.mechanism || "·"],
  ];

  const head = h(
    View,
    { style: s.th, fixed: true },
    text([s.thText, col.doc], "Documento"),
    text([s.thText, col.date], "Data"),
    text([s.thText, col.num], "Total"),
    text([s.thText, col.num], "IVA"),
    text([s.thText, col.last], "Valor pago"),
  );
  const rows = data.rows.length
    ? data.rows.map((r) =>
        h(
          View,
          { key: r.number, style: s.tr, wrap: false },
          text([col.doc, s.semibold], r.number),
          text(col.date, r.issueDate ? formatDateIso(r.issueDate) : "·"),
          text(col.num, r.total ? formatMoney(r.total) : "·"),
          text(col.num, r.taxTotal ? formatMoney(r.taxTotal) : "·"),
          text([col.last, s.semibold], formatMoney(r.amount)),
        ),
      )
    : [h(View, { key: "empty", style: s.tr }, text(s.muted, "Sem documentos imputados."))];

  const bottom = h(
    View,
    { style: s.bottom, wrap: false },
    h(View, { style: s.bottomLeft }),
    h(View, { style: s.bottomRight }, ...totalBox("Total recebido", data.total, words)),
  );

  const closing = h(
    View,
    { style: s.closing, wrap: false },
    company.footer ? text(s.small, company.footer) : null,
    data.state === "draft" ? text(s.legal, `${DRAFT_MARK} · Não comunicado à AGT`) : null,
  );

  return pdfDocument(
    title,
    company,
    data.issuedAt,
    h(
      Page,
      { size: "A4", style: s.page },
      watermarkText(data.state, "ANULADO"),
      headerBlock(company, { label: "Recebemos de", name: customer?.name || "Cliente por escolher", address: customerAddress(customer) }, data.fiscalMarks),
      ...titleBlock("Recibo", data.number, data.state, "AOA", "Anulado"),
      metaTable(meta),
      notesPanel("Observações", [data.notes]),
      head,
      ...rows,
      bottom,
      closing,
      pageFooter(title, data.fiscalMarks),
    ),
  );
}
