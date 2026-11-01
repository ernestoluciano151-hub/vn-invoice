import Decimal from "decimal.js";
import type { RoundingMode, RoundingPolicy } from "./types.ts";

/** Aritmética do motor: mesma configuração que invoicing/domain/money.ts (equivalência). */
export const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type D = Decimal;

/**
 * Política v1 — reproduz o comportamento actual (docs/fiscal-engine/current-behavior.md):
 * bruto e desconto meio-para-cima; imposto por excesso (regra AGT de taxContribution, AGT-DOC-06).
 */
export const ROUNDING_V1: RoundingPolicy = {
  id: "rounding-v1",
  gross: "half_up",
  discount: "half_up",
  tax: "up",
  places: 2,
};

const MODE: Record<RoundingMode, Decimal.Rounding> = {
  half_up: Decimal.ROUND_HALF_UP,
  up: Decimal.ROUND_UP,
};

export function roundWith(value: Decimal.Value, mode: RoundingMode, places: number): D {
  return new D(value).toDecimalPlaces(places, MODE[mode]);
}
