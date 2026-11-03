import type { TaxRate } from "../config/tax-rates.ts";
import { calculateFiscalDocument } from "../../fiscal-engine/domain/calculate.ts";
import { ROUNDING_V1 } from "../../fiscal-engine/domain/rounding.ts";
import { documentTotalsFromResult, legacyRuleId, lineFromLegacy, ruleFromLegacyTaxRate } from "../../fiscal-engine/legacy-adapter.ts";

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
 * Migração M2 (docs/fiscal-engine/migration-plan.md, autorizada pelo responsável a 03/11/2026): este
 * cálculo é agora uma fachada do Fiscal Engine. A assinatura e os valores são os de antes; a prova é
 * `tests/fiscal-engine/equivalence.test.ts`, contra uma cópia congelada do cálculo anterior.
 *
 * Regras (as do motor, ROUNDING_V1): 2 casas por linha antes de somar (docs/invoicing.md §5); bruto e
 * desconto meio-para-cima [ARQ]; imposto por excesso ao cêntimo seguinte, como exige a AGT para
 * `taxContribution` (AGT-FE-v1, Registar Factura; registo AGT-DOC-06).
 *
 * As taxas recebidas já foram escolhidas para a data do documento (`documentTaxRates`), por isso a
 * vigência não volta a ser avaliada aqui e uma taxa passada é aplicada, como antes. A verificação com o
 * catálogo real (regra activa e em vigor na data) é a da emissão: `fiscal-engine/issuance.ts`.
 */
const FACADE_DATE = "2000-01-01";

export function calculateDocument(lines: LineInput[], rates: readonly TaxRate[]): DocumentTotals {
  const result = calculateFiscalDocument(
    { fiscalDate: FACADE_DATE, catalog: rates.map(ruleFromLegacyTaxRate), rounding: ROUNDING_V1, simulateConfirmedRules: true },
    lines.map((l, i) => lineFromLegacy(l, `l${i}`)),
  );
  const byRule = new Map(rates.map((r) => [legacyRuleId(r.id), r.id]));
  return documentTotalsFromResult(result, (ruleId) => byRule.get(ruleId) ?? ruleId);
}

/** Uma linha sozinha, com a mesma regra do documento (sem taxa: imposto 0). */
export function calculateLine(line: LineInput, rate: TaxRate | undefined): LineResult {
  return calculateDocument([line], rate ? [rate] : []).lines[0];
}
