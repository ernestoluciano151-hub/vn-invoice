/**
 * Leitura da resposta do BNA para a taxa de referência.
 *
 * [OBSERVADO, 01/11/2026] O sítio oficial www.bna.ao obtém as taxas de
 * `GET /service/rest/taxas/get/taxa/referencia?moeda=<usd|eur>&tipocambio=<b|g>`
 * (b = "Taxa de referencia - VENDA", g = "Taxa de Referência - COMPRA").
 * Não é uma API pública documentada: pode mudar sem aviso, por isso a leitura é
 * estrita e qualquer desvio é tratado como falha (o utilizador pode então
 * indicar a taxa manualmente).
 */
import { isValidRate } from "../domain/convert.ts";
import type { ExchangeRate, ForeignCurrency } from "../types.ts";

export const BNA_BASE_URL = "https://www.bna.ao";

export function bnaReferenceRateUrl(currency: ForeignCurrency): string {
  return `${BNA_BASE_URL}/service/rest/taxas/get/taxa/referencia?moeda=${currency.toLowerCase()}&tipocambio=b`;
}

export type BnaParseResult = { ok: true; rate: ExchangeRate } | { ok: false; reason: string };

export function parseBnaReferenceRate(body: unknown, currency: ForeignCurrency, fetchedAt: string): BnaParseResult {
  if (typeof body !== "object" || body === null) return { ok: false, reason: "Resposta vazia ou inválida." };
  const b = body as { success?: unknown; genericResponse?: unknown };
  if (b.success !== true || !Array.isArray(b.genericResponse) || b.genericResponse.length !== 1) {
    return { ok: false, reason: "Formato de resposta inesperado." };
  }
  const r = b.genericResponse[0] as Record<string, unknown>;
  if (r.codigoMoeda !== currency) return { ok: false, reason: `Moeda inesperada: ${String(r.codigoMoeda)}.` };
  if (r.tipoCambio !== "B") return { ok: false, reason: "A taxa recebida não é a de venda." };
  if (typeof r.taxa !== "number" || !Number.isFinite(r.taxa)) return { ok: false, reason: "Taxa em falta." };
  // O JSON traz um número; converte-se para texto com as 3 casas publicadas pelo BNA.
  const rate = r.taxa.toFixed(3).replace(/\.?0+$/, "");
  if (!isValidRate(rate)) return { ok: false, reason: "Taxa fora do intervalo esperado." };
  if (typeof r.data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.data)) return { ok: false, reason: "Data da taxa em falta." };
  return { ok: true, rate: { currency, rate, rateDate: r.data, kind: "sell", source: "BNA", fetchedAt } };
}
