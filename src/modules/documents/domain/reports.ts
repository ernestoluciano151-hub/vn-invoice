/**
 * Relatórios (puro, sem I/O). Lêem só os totais congelados na emissão (docs/fiscal-engine/architecture.md
 * §«Recibos, pagamentos, relatórios e SAF-T lêem o snapshot»): nenhum imposto é recalculado aqui.
 * As regras de «facturado», «recebido» e «em aberto» são as do painel (insights.ts), para os números
 * baterem certo entre as duas páginas.
 *
 * - Fiscais: tipos que somam à facturação e a nota de crédito (com sinal negativo).
 * - Pró-formas: mostradas à parte, sem valor fiscal, nunca somadas ao facturado.
 * - Anulados: aparecem na lista, marcados, e não entram em nenhum total.
 */
import { Money, ZERO } from "../../invoicing/domain/money.ts";
import { getDocumentType, type DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import { isValidIsoDate } from "../../invoicing/config/commercial-terms.ts";
import { BILLED_TYPES, billed, customerKey, proformasIssued, received, type Range } from "./insights.ts";
import { receiptTotal } from "./receipts.ts";
import { SETTLEABLE_TYPES, isIssued, settlement } from "./settlement.ts";
import type { StoredDocument } from "../stored.ts";

export type ReportGroup = "fiscal" | "proforma" | "receipt" | "other";

export const REPORT_GROUP_LABELS: Record<ReportGroup, string> = {
  fiscal: "Documentos fiscais",
  proforma: "Pró-formas (sem valor fiscal)",
  receipt: "Recibos",
  other: "Outros",
};

export function reportGroup(type: DocumentTypeCode): ReportGroup {
  if (type === "credit_note" || BILLED_TYPES.includes(type)) return "fiscal";
  if (type === "proforma") return "proforma";
  if (type === "receipt") return "receipt";
  return "other";
}

/** Uma linha por documento numerado no período. Valores com sinal (a nota de crédito é negativa). */
export type ReportRow = {
  id: string;
  type: DocumentTypeCode;
  typeLabel: string;
  group: ReportGroup;
  number: string;
  issueDate: string;
  customerName: string;
  customerTaxId: string;
  cancelled: boolean;
  /** null no recibo: não tem base nem imposto próprios. */
  net: string | null;
  tax: string | null;
  total: string;
};

const inRange = (date: string, r: Range) => date >= r.from && date <= r.to;

function signOf(type: DocumentTypeCode): 1 | -1 {
  return type === "credit_note" ? -1 : 1;
}

/** Documentos emitidos ou anulados no período, por data e número. Rascunhos nunca. */
export function documentRows(docs: readonly StoredDocument[], r: Range): ReportRow[] {
  const rows: ReportRow[] = [];
  for (const d of docs) {
    if (d.status === "draft" || !d.number || !inRange(d.draft.issueDate, r)) continue;
    const group = reportGroup(d.type);
    const sign = signOf(d.type);
    const signed = (value: string) => new Money(value).times(sign).toFixed(2);
    const isReceipt = d.type === "receipt";
    if (!isReceipt && !d.totals) continue;
    rows.push({
      id: d.id,
      type: d.type,
      typeLabel: getDocumentType(d.type).label,
      group,
      number: d.number,
      issueDate: d.draft.issueDate,
      customerName: d.draft.customer?.name ?? "",
      customerTaxId: d.draft.customer?.taxId ?? "",
      cancelled: d.status === "cancelled",
      net: isReceipt ? null : signed(d.totals!.netTotal),
      tax: isReceipt ? null : signed(d.totals!.taxTotal),
      total: isReceipt ? new Money(receiptTotal(d.payment)).toFixed(2) : signed(d.totals!.total),
    });
  }
  return rows.sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number, "pt", { numeric: true }));
}

export type GroupTotal = { group: ReportGroup; count: number; net: string; tax: string; total: string };

/** Totais por grupo, só dos emitidos (os anulados ficam de fora). */
export function groupTotals(rows: readonly ReportRow[]): GroupTotal[] {
  const groups: ReportGroup[] = ["fiscal", "proforma", "receipt", "other"];
  return groups
    .map((group) => {
      const list = rows.filter((r) => r.group === group && !r.cancelled);
      return {
        group,
        count: list.length,
        net: list.reduce((s, r) => s.plus(r.net ?? 0), ZERO).toFixed(2),
        tax: list.reduce((s, r) => s.plus(r.tax ?? 0), ZERO).toFixed(2),
        total: list.reduce((s, r) => s.plus(r.total), ZERO).toFixed(2),
      };
    })
    .filter((g) => g.count > 0);
}

export type PeriodSummary = {
  billedNet: string;
  billedTax: string;
  billedTotal: string;
  received: string;
  proformaCount: number;
  proformaTotal: string;
  cancelledCount: number;
};

export function periodSummary(docs: readonly StoredDocument[], r: Range): PeriodSummary {
  const b = billed(docs, r);
  const p = proformasIssued(docs, r);
  return {
    billedNet: b.net.toFixed(2),
    billedTax: b.tax.toFixed(2),
    billedTotal: b.total.toFixed(2),
    received: received(docs, r).toFixed(2),
    proformaCount: p.count,
    proformaTotal: p.total.toFixed(2),
    cancelledCount: docs.filter((d) => d.status === "cancelled" && d.number && inRange(d.draft.issueDate, r)).length,
  };
}

export type TaxRow = { taxRateId: string; label: string; ratePercent: string; base: string; tax: string; documents: number };

/** Base e imposto por taxa, somados a partir do quadro de impostos congelado de cada documento fiscal. */
export function taxSummary(docs: readonly StoredDocument[], r: Range): TaxRow[] {
  const by = new Map<string, { row: Omit<TaxRow, "base" | "tax">; base: Money; tax: Money }>();
  for (const d of docs) {
    if (!isIssued(d) || !d.totals || reportGroup(d.type) !== "fiscal" || !inRange(d.draft.issueDate, r)) continue;
    const sign = signOf(d.type);
    for (const t of d.totals.taxes) {
      const key = `${t.taxRateId}|${t.ratePercent}`;
      const entry = by.get(key) ?? { row: { taxRateId: t.taxRateId, label: t.label, ratePercent: t.ratePercent, documents: 0 }, base: ZERO, tax: ZERO };
      entry.base = entry.base.plus(new Money(t.base).times(sign));
      entry.tax = entry.tax.plus(new Money(t.tax).times(sign));
      entry.row.documents += 1;
      by.set(key, entry);
    }
  }
  return [...by.values()]
    .map((e) => ({ ...e.row, base: e.base.toFixed(2), tax: e.tax.toFixed(2) }))
    .sort((a, b) => new Money(b.ratePercent).comparedTo(a.ratePercent) || a.label.localeCompare(b.label, "pt"));
}

export type CustomerRow = { key: string; name: string; taxId: string; documents: number; net: string; tax: string; total: string; openToday: string };

/**
 * Facturado por cliente no período (documentos fiscais) e o que esse cliente deve hoje, em todos os
 * documentos, não só nos do período.
 */
export function customerSummary(docs: readonly StoredDocument[], r: Range): CustomerRow[] {
  const by = new Map<string, { name: string; taxId: string; documents: number; net: Money; tax: Money; total: Money; open: Money }>();
  const entry = (c: NonNullable<StoredDocument["draft"]["customer"]>) => {
    const key = customerKey(c);
    const e = by.get(key) ?? { name: c.name, taxId: c.taxId.trim(), documents: 0, net: ZERO, tax: ZERO, total: ZERO, open: ZERO };
    by.set(key, e);
    return e;
  };
  for (const d of docs) {
    const c = d.draft.customer;
    if (!c || !isIssued(d) || !d.totals || reportGroup(d.type) !== "fiscal" || !inRange(d.draft.issueDate, r)) continue;
    const sign = signOf(d.type);
    const e = entry(c);
    e.documents += 1;
    e.net = e.net.plus(new Money(d.totals.netTotal).times(sign));
    e.tax = e.tax.plus(new Money(d.totals.taxTotal).times(sign));
    e.total = e.total.plus(new Money(d.totals.total).times(sign));
  }
  for (const d of docs) {
    const c = d.draft.customer;
    if (!c || !isIssued(d) || !SETTLEABLE_TYPES.includes(d.type) || !by.has(customerKey(c))) continue;
    const e = by.get(customerKey(c))!;
    e.open = e.open.plus(settlement(d, docs).open);
  }
  return [...by.entries()]
    .map(([key, e]) => ({
      key,
      name: e.name,
      taxId: e.taxId,
      documents: e.documents,
      net: e.net.toFixed(2),
      tax: e.tax.toFixed(2),
      total: e.total.toFixed(2),
      openToday: e.open.toFixed(2),
    }))
    .sort((a, b) => new Money(b.total).comparedTo(a.total) || a.name.localeCompare(b.name, "pt"));
}

// ------------------------------------------------------------------------------------------------
// Período pedido
// ------------------------------------------------------------------------------------------------

/** Máximo de um pedido: evita listas enormes por engano. */
export const MAX_RANGE_DAYS = 366 * 3;

export type RangeResult = { ok: true; range: Range } | { ok: false; error: string; range: Range };

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Lê «de» e «até» do pedido; sem eles, o mês corrente até hoje. Em erro, devolve também o período por omissão. */
export function parseRange(from: string | undefined, to: string | undefined, today: string): RangeResult {
  const fallback = { from: `${today.slice(0, 7)}-01`, to: today };
  if (!from && !to) return { ok: true, range: fallback };
  const f = from ?? fallback.from;
  const t = to ?? today;
  if (!isValidIsoDate(f) || !isValidIsoDate(t)) return { ok: false, error: "Escolha datas válidas.", range: fallback };
  if (f > t) return { ok: false, error: "A data de início tem de ser anterior ou igual à data de fim.", range: fallback };
  if (daysBetween(f, t) > MAX_RANGE_DAYS) return { ok: false, error: "Escolha um período até três anos.", range: fallback };
  return { ok: true, range: { from: f, to: t } };
}

/** Atalhos de período, sempre a partir de hoje (Luanda). */
export function rangePresets(today: string): { key: string; label: string; range: Range }[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const pad = (m: number) => String(m).padStart(2, "0");
  return [
    { key: "month", label: "Este mês", range: { from: `${year}-${pad(month)}-01`, to: today } },
    { key: "previous-month", label: "Mês passado", range: { from: `${prevYear}-${pad(prevMonth)}-01`, to: lastDay(prevYear, prevMonth) } },
    { key: "year", label: "Este ano", range: { from: `${year}-01-01`, to: today } },
    { key: "previous-year", label: "Ano passado", range: { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` } },
  ];
}

// ------------------------------------------------------------------------------------------------
// Exportação CSV
// ------------------------------------------------------------------------------------------------

/** Texto que uma folha de cálculo podia ler como fórmula leva um apóstrofo à frente (injecção CSV). */
function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Valores em decimal com vírgula, como o Excel em português espera; números nunca levam apóstrofo. */
function csvAmount(value: string | null): string {
  return value === null ? "" : value.replace(".", ",");
}

/**
 * CSV com ponto e vírgula e BOM UTF-8, para abrir directamente no Excel em português.
 * Os valores são exactamente os da lista (totais congelados), com sinal na nota de crédito.
 */
export function documentRowsCsv(rows: readonly ReportRow[]): string {
  const header = ["Data", "Tipo", "Número", "Cliente", "NIF do cliente", "Estado", "Base", "Imposto", "Total"];
  const lines = rows.map((r) =>
    [
      r.issueDate,
      csvText(r.typeLabel),
      csvText(r.number),
      csvText(r.customerName),
      csvText(r.customerTaxId),
      r.cancelled ? "Anulado" : "Emitido",
      csvAmount(r.net),
      csvAmount(r.tax),
      csvAmount(r.total),
    ].join(";"),
  );
  return `﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}
