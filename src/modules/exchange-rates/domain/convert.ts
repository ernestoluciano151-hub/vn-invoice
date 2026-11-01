/**
 * Equivalência em moeda estrangeira de um valor em kwanzas.
 *
 * O documento é SEMPRE emitido em kwanzas (DP 71/25, art. 10.º, n.º 1, d) — IVA-FX-02);
 * a equivalência é informativa. Arredondamento meio-para-cima a 2 casas, como o
 * resto do cálculo e as conversões da especificação AGT.
 */
import Decimal from "decimal.js";
import type { ExchangeRate } from "../types.ts";

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** Taxa válida: decimal positivo com até 6 casas (o BNA publica 3). */
export function isValidRate(rate: string): boolean {
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(rate)) return false;
  return new D(rate).greaterThan(0);
}

/** Valor em kwanzas ÷ taxa (Kz por unidade estrangeira), arredondado a 2 casas. */
export function aoaToForeign(amountAoa: string, rate: string): string {
  if (!isValidRate(rate)) throw new Error(`Taxa de câmbio inválida: ${rate}`);
  return new D(amountAoa).dividedBy(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** A taxa é de um dia anterior à data do documento (ex.: fim-de-semana, feriado, falha da fonte)? */
export function rateAgeDays(rate: Pick<ExchangeRate, "rateDate">, documentDate: string): number {
  const ms = Date.parse(`${documentDate}T00:00:00Z`) - Date.parse(`${rate.rateDate}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}
