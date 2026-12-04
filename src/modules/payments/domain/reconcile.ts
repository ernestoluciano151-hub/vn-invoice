import Decimal from "decimal.js";
import type { ProviderCharge } from "./provider.ts";

/**
 * Conciliação diária (doc. 03 §3.2, doc. 05 §9 regra 5): compara um pagamento nosso com a mesma cobrança na
 * EasyPay. Puro, sem I/O. Só diz se bate certo: nunca muda o estado do pagamento nem activa nada (D-06). Um
 * pagamento que a EasyPay dá como pago e nós não continua a ser decidido pelo caminho automático (reconsulta).
 */
export type OurPayment = {
  merchantTransactionId: string;
  /** "pending", "paid", "failed", "expired" ou "discrepancy". */
  status: string;
  amount: string;
};

export const RECONCILE_KINDS = [
  "missing_at_provider",
  "transaction_mismatch",
  "currency_mismatch",
  "amount_mismatch",
  "paid_not_recorded",
  "recorded_not_paid",
  "state_mismatch",
  "unknown_state",
  "under_review",
] as const;
export type ReconcileKind = (typeof RECONCILE_KINDS)[number];

export type ReconcileResult = { result: "match" } | { result: "difference"; kind: ReconcileKind };

export const RECONCILE_KIND_LABELS: Record<ReconcileKind, string> = {
  missing_at_provider: "A EasyPay não encontra esta cobrança",
  transaction_mismatch: "O identificador da transacção não é o nosso",
  currency_mismatch: "Moeda diferente",
  amount_mismatch: "Valor diferente",
  paid_not_recorded: "Paga na EasyPay, por confirmar do nosso lado",
  recorded_not_paid: "Confirmada do nosso lado, não paga na EasyPay",
  state_mismatch: "Estados diferentes",
  unknown_state: "Estado desconhecido na EasyPay",
  under_review: "Já está em revisão",
};

/** Estados da EasyPay que batem com cada estado nosso. */
const MATCHING: Record<string, readonly ProviderCharge["state"][]> = {
  pending: ["pending"],
  paid: ["paid"],
  failed: ["failed"],
  // A referência expira do nosso lado; a EasyPay pode continuar a mostrá-la por pagar, falhada ou já expirada.
  expired: ["pending", "failed", "expired"],
};

export function reconcileCharge(ours: OurPayment, theirs: ProviderCharge | null): ReconcileResult {
  if (!theirs) return { result: "difference", kind: "missing_at_provider" };
  if (theirs.merchantTransactionId !== ours.merchantTransactionId) return { result: "difference", kind: "transaction_mismatch" };
  if (theirs.currency !== "AOA") return { result: "difference", kind: "currency_mismatch" };
  if (!sameAmount(theirs.amount, ours.amount)) return { result: "difference", kind: "amount_mismatch" };
  if (ours.status === "discrepancy") return { result: "difference", kind: "under_review" };
  if (theirs.state === "unknown") return { result: "difference", kind: "unknown_state" };
  if (theirs.state === "paid" && ours.status !== "paid") return { result: "difference", kind: "paid_not_recorded" };
  if (ours.status === "paid" && theirs.state !== "paid") return { result: "difference", kind: "recorded_not_paid" };
  return MATCHING[ours.status]?.includes(theirs.state) ? { result: "match" } : { result: "difference", kind: "state_mismatch" };
}

function sameAmount(a: string, b: string): boolean {
  try {
    return new Decimal(a).equals(new Decimal(b));
  } catch {
    return false;
  }
}

/** Dia da volta em AAAA-MM-DD, fuso Africa/Luanda. */
export function luandaDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Hora (0 a 23) em Luanda. */
export function luandaHour(at: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Luanda", hour: "2-digit", hourCycle: "h23" }).format(at));
}

/** A volta do dia corre a partir das 6h de Luanda, quando a EasyPay já fechou o dia anterior. */
export const RECONCILE_FROM_HOUR = 6;
/** Janela de comparação: cobranças criadas nos últimos 30 dias. */
export const RECONCILE_WINDOW_DAYS = 30;

export function shouldRunToday(now: Date, lastRunDay: string | null): boolean {
  return luandaHour(now) >= RECONCILE_FROM_HOUR && lastRunDay !== luandaDay(now);
}

/**
 * Uma célula de CSV. Aspas sempre; um valor que comece por =, +, -, @, tabulação ou retorno ganha um apóstrofo
 * à frente, para que o Excel ou o LibreOffice não o executem como fórmula (injecção de CSV).
 */
export function csvCell(value: string | null | undefined): string {
  let text = value ?? "";
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Linhas separadas por CRLF e ponto e vírgula, como o Excel em português espera. Começa com BOM UTF-8. */
export function toCsv(rows: (string | null | undefined)[][]): string {
  return "﻿" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
