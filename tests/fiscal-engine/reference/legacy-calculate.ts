// CÓPIA CONGELADA do cálculo anterior à migração M2 (src/modules/invoicing/domain/calculate.ts no commit
// 0df0f86). Não se altera: é a referência dos testes de equivalência, para provar que a fachada sobre o
// Fiscal Engine dá exactamente os mesmos valores. Só para testes; nada em src/ a importa.
import { Money, ZERO, round2, roundUp2 } from "../../../src/modules/invoicing/domain/money.ts";
import type { TaxRate } from "../../../src/modules/invoicing/config/tax-rates.ts";

export type LineInput = {
  quantity: string; // decimal canónico
  unitPrice: string; // decimal canónico
  discountPercent: string; // 0–100
  taxRateId: string;
};

export type LineResult = {
  gross: string;
  discount: string;
  base: string;
  tax: string;
  total: string;
};

export type TaxBreakdown = {
  taxRateId: string;
  label: string;
  ratePercent: string;
  base: string;
  tax: string;
};

export type DocumentTotals = {
  lines: LineResult[];
  subtotal: string; // Σ bruto
  discountTotal: string; // Σ desconto
  netTotal: string; // Σ base
  taxTotal: string;
  total: string;
  taxes: TaxBreakdown[];
};

/**
 * Cálculo por linha, com arredondamento a 2 casas por linha antes de somar
 * (docs/invoicing.md §5). O backend deve usar exactamente esta função.
 *
 * Imposto: arredondado POR EXCESSO ao cêntimo seguinte, como exige a AGT para
 * `taxContribution` (AGT-FE-v1, Registar Factura; registo AGT-DOC-06). Assim o
 * total mostrado ao cliente coincide com o comunicado (E22).
 * Bruto e desconto: meio-para-cima [ARQ].
 */
export function calculateLine(line: LineInput, rate: TaxRate | undefined): LineResult {
  const gross = round2(new Money(line.quantity).times(line.unitPrice));
  const discount = round2(gross.times(line.discountPercent).dividedBy(100));
  const base = gross.minus(discount);
  const tax = rate ? roundUp2(base.times(rate.ratePercent).dividedBy(100)) : ZERO;
  return {
    gross: gross.toFixed(2),
    discount: discount.toFixed(2),
    base: base.toFixed(2),
    tax: tax.toFixed(2),
    total: base.plus(tax).toFixed(2),
  };
}

export function calculateDocument(
  lines: LineInput[],
  rates: readonly TaxRate[],
): DocumentTotals {
  const rateById = new Map(rates.map((r) => [r.id, r]));
  const results = lines.map((l) => calculateLine(l, rateById.get(l.taxRateId)));

  let subtotal = ZERO;
  let discountTotal = ZERO;
  let netTotal = ZERO;
  let taxTotal = ZERO;
  const byRate = new Map<string, { base: Money; tax: Money }>();

  results.forEach((r, i) => {
    subtotal = subtotal.plus(r.gross);
    discountTotal = discountTotal.plus(r.discount);
    netTotal = netTotal.plus(r.base);
    taxTotal = taxTotal.plus(r.tax);
    const id = lines[i].taxRateId;
    const acc = byRate.get(id) ?? { base: ZERO, tax: ZERO };
    byRate.set(id, { base: acc.base.plus(r.base), tax: acc.tax.plus(r.tax) });
  });

  const taxes: TaxBreakdown[] = [];
  for (const [id, acc] of byRate) {
    const rate = rateById.get(id);
    if (!rate || rate.kind === "none") continue;
    taxes.push({
      taxRateId: id,
      label: rate.label,
      ratePercent: rate.ratePercent,
      base: acc.base.toFixed(2),
      tax: acc.tax.toFixed(2),
    });
  }

  return {
    lines: results,
    subtotal: subtotal.toFixed(2),
    discountTotal: discountTotal.toFixed(2),
    netTotal: netTotal.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    total: netTotal.plus(taxTotal).toFixed(2),
    taxes,
  };
}
