/**
 * Quota mensal de documentos (D-03, decidido a 03/11/2026, docs/consolidacao/04 §4). Puro, sem I/O.
 * Contam as facturas, facturas-recibo, globais, de adiantamento e notas de débito emitidas; anular não
 * devolve o lugar. Notas de crédito, recibos, pró-formas, rascunhos e reenvios não contam nem são
 * bloqueados pela quota (a subscrição expirada bloqueia tudo, D-20, ver status.ts).
 */
import type { DocumentTypeCode } from "../../invoicing/config/document-types.ts";

export const QUOTA_DOCUMENT_TYPES: readonly DocumentTypeCode[] = ["invoice", "invoice_receipt", "global_invoice", "advance_invoice", "debit_note"];

export function countsTowardQuota(type: DocumentTypeCode): boolean {
  return QUOTA_DOCUMENT_TYPES.includes(type);
}

/** Mês de calendário da quota («AAAA-MM») a partir do dia de Luanda («AAAA-MM-DD»). */
export function quotaMonth(luandaDay: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(luandaDay)) throw new Error("Dia inválido para a quota.");
  return luandaDay.slice(0, 7);
}

export type QuotaUsage = { used: number; limit: number };

export function quotaLeft(u: QuotaUsage): number {
  return Math.max(0, u.limit - u.used);
}
