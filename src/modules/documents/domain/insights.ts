/**
 * Indicadores do dashboard (puro, sem I/O). Uma só regra para todos os números,
 * para que «hoje», «este mês», o gráfico e o quadro por trimestre batam certo
 * entre si (no FactPlus «hoje» chegou a ser maior do que «este mês»).
 *
 * - Facturado: documentos fiscais emitidos, pela data de emissão, menos as notas
 *   de crédito emitidas. Pró-formas, rascunhos e anulados não contam.
 *   Adiantamento e factura final contam os dois enquanto a regularização estiver
 *   por confirmar (P-LEG-09).
 * - Recebido: recibos emitidos, pela data do recibo, e facturas-recibo, pela
 *   data de emissão.
 * - Em aberto: saldo de `settlement.ts`, por antiguidade do vencimento.
 */
import { Money, ZERO } from "../../invoicing/domain/money.ts";
import type { DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import { receiptTotal } from "./receipts.ts";
import { SETTLEABLE_TYPES, isIssued, settlement } from "./settlement.ts";
import type { StoredDocument } from "../stored.ts";

/** Somam à facturação; a nota de crédito subtrai. */
export const BILLED_TYPES: readonly DocumentTypeCode[] = ["invoice", "invoice_receipt", "global_invoice", "advance_invoice", "debit_note"];

export type Range = { from: string; to: string }; // AAAA-MM-DD, inclusivo

const inRange = (date: string, r: Range) => date >= r.from && date <= r.to;

/** Facturado e IVA no intervalo (líquidos de notas de crédito). */
export function billed(docs: readonly StoredDocument[], r: Range): { net: Money; total: Money; tax: Money } {
  let total = ZERO;
  let tax = ZERO;
  let net = ZERO;
  for (const d of docs) {
    if (!isIssued(d) || !d.totals || !inRange(d.draft.issueDate, r)) continue;
    const sign = d.type === "credit_note" ? -1 : BILLED_TYPES.includes(d.type) ? 1 : 0;
    if (!sign) continue;
    total = total.plus(new Money(d.totals.total).times(sign));
    tax = tax.plus(new Money(d.totals.taxTotal).times(sign));
    net = net.plus(new Money(d.totals.netTotal).times(sign));
  }
  return { net, total, tax };
}

/** Recebido no intervalo: recibos emitidos e facturas-recibo. */
export function received(docs: readonly StoredDocument[], r: Range): Money {
  let sum = ZERO;
  for (const d of docs) {
    if (!isIssued(d) || !inRange(d.draft.issueDate, r)) continue;
    if (d.type === "receipt") sum = sum.plus(receiptTotal(d.payment));
    else if (d.type === "invoice_receipt" && d.totals) sum = sum.plus(d.totals.total);
  }
  return sum;
}

/** Pró-formas emitidas no intervalo (incluindo as já convertidas; sem as anuladas). */
export function proformasIssued(docs: readonly StoredDocument[], r: Range): { count: number; total: Money } {
  const list = docs.filter((d) => d.type === "proforma" && isIssued(d) && d.totals && inRange(d.draft.issueDate, r));
  return { count: list.length, total: list.reduce((s, d) => s.plus(d.totals!.total), ZERO) };
}

function lastDay(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

export function monthRange(year: number, month: number): Range {
  return { from: `${year}-${String(month).padStart(2, "0")}-01`, to: lastDay(year, month) };
}

export function yearRange(year: number): Range {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** O mesmo dia/intervalo um ano antes (29/02 passa a 28/02). */
export function previousYear(r: Range): Range {
  const back = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const day = Math.min(d, Number(lastDay(y - 1, m).slice(8)));
    return `${y - 1}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  return { from: back(r.from), to: back(r.to) };
}

/** Variação percentual com 1 casa; null quando não há base de comparação. */
export function change(current: Money, previous: Money): string | null {
  if (previous.isZero()) return null;
  return current.minus(previous).dividedBy(previous.abs()).times(100).toDecimalPlaces(1).toFixed(1);
}

export type Metric = "billed" | "received" | "proformas";

/** Valor por mês do ano (12 posições), para o gráfico. */
export function monthlySeries(docs: readonly StoredDocument[], year: number, metric: Metric): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const r = monthRange(year, i + 1);
    const v = metric === "billed" ? billed(docs, r).total : metric === "received" ? received(docs, r) : proformasIssued(docs, r).total;
    return v.toFixed(2);
  });
}

export type QuarterRow = { quarter: 1 | 2 | 3 | 4; billed: string; tax: string; net: string; received: string };

/** Quadro por trimestre do ano; «recebido» pela data do recibo, não da factura. */
export function quarterSummary(docs: readonly StoredDocument[], year: number): QuarterRow[] {
  return ([1, 2, 3, 4] as const).map((q) => {
    const r = { from: monthRange(year, q * 3 - 2).from, to: monthRange(year, q * 3).to };
    const b = billed(docs, r);
    return { quarter: q, billed: b.total.toFixed(2), tax: b.tax.toFixed(2), net: b.net.toFixed(2), received: received(docs, r).toFixed(2) };
  });
}

export type AgingBucket = { key: "current" | "d30" | "d60" | "d90" | "older"; label: string; amount: string; count: number };

const BUCKETS: { key: AgingBucket["key"]; label: string; max: number }[] = [
  { key: "current", label: "A vencer", max: 0 },
  { key: "d30", label: "Vencido há 1 a 30 dias", max: 30 },
  { key: "d60", label: "Vencido há 31 a 60 dias", max: 60 },
  { key: "d90", label: "Vencido há 61 a 90 dias", max: 90 },
  { key: "older", label: "Vencido há mais de 90 dias", max: Infinity },
];

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Em aberto por antiguidade do vencimento (só o que se deve, sem misturar com o recebido). */
export function aging(docs: readonly StoredDocument[], today: string): AgingBucket[] {
  const acc = BUCKETS.map((b) => ({ key: b.key, label: b.label, amount: ZERO, count: 0 }));
  for (const d of docs) {
    if (!isIssued(d) || !SETTLEABLE_TYPES.includes(d.type)) continue;
    const open = new Money(settlement(d, docs).open);
    if (!open.gt(0)) continue;
    const late = daysBetween(d.draft.dueDate, today);
    const i = BUCKETS.findIndex((b) => late <= b.max);
    acc[i].amount = acc[i].amount.plus(open);
    acc[i].count += 1;
  }
  return acc.map((b) => ({ ...b, amount: b.amount.toFixed(2) }));
}

/** O mesmo cliente em documentos diferentes: pelo NIF quando existe, senão pela ficha. */
export function customerKey(c: { id: string; taxId: string }): string {
  return c.taxId.trim() ? `nif:${c.taxId.trim().toUpperCase()}` : `id:${c.id}`;
}

/** `firstDocumentId`: o documento em aberto que vence primeiro (o recibo abre a partir dele). */
export type Debtor = { key: string; name: string; open: string; overdue: string; documents: number; share: string; firstDocumentId: string };

/** Clientes com mais valor em aberto, com a parte de cada um no total. */
export function topDebtors(docs: readonly StoredDocument[], today: string, limit = 5): Debtor[] {
  const by = new Map<string, { name: string; open: Money; overdue: Money; documents: number; first: StoredDocument }>();
  let all = ZERO;
  for (const d of docs) {
    const c = d.draft.customer;
    if (!c || !isIssued(d) || !SETTLEABLE_TYPES.includes(d.type)) continue;
    const open = new Money(settlement(d, docs).open);
    if (!open.gt(0)) continue;
    const key = customerKey(c);
    const row = by.get(key) ?? { name: c.name, open: ZERO, overdue: ZERO, documents: 0, first: d };
    row.open = row.open.plus(open);
    if (d.draft.dueDate < row.first.draft.dueDate) row.first = d;
    if (d.draft.dueDate < today) row.overdue = row.overdue.plus(open);
    row.documents += 1;
    by.set(key, row);
    all = all.plus(open);
  }
  return [...by.entries()]
    .sort((a, b) => b[1].open.comparedTo(a[1].open))
    .slice(0, limit)
    .map(([key, r]) => ({
      key,
      name: r.name,
      open: r.open.toFixed(2),
      overdue: r.overdue.toFixed(2),
      documents: r.documents,
      share: all.isZero() ? "0" : r.open.dividedBy(all).times(100).toDecimalPlaces(0).toFixed(0),
      firstDocumentId: r.first.id,
    }));
}
