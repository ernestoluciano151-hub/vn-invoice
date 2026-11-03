/**
 * Ponte entre o modelo antigo (TaxRate / LineInput de invoicing) e o Fiscal Engine.
 * Usada pela fachada `invoicing/domain/calculate.ts` (passo M2, 03/11/2026) e pelos testes de equivalência.
 */
import type { TaxRate } from "../invoicing/config/tax-rates.ts";
import type { DocumentTotals, LineInput } from "../invoicing/domain/calculate.ts";
import { NO_TAX } from "../invoicing/config/tax-rates.ts";
import { RULE_UNCONFIGURED } from "./catalog/catalog-v1.ts";
import type { FiscalLineInput, FiscalResult, FiscalRule } from "./domain/types.ts";

const TREATMENT = { none: "unconfigured", standard: "subject", exempt: "exempt" } as const;

/** Converte uma taxa antiga numa regra. `confirmed:true` → active (o motor antigo aplicava-a). */
export function ruleFromLegacyTaxRate(rate: TaxRate): FiscalRule {
  const id = rate.id === NO_TAX.id ? RULE_UNCONFIGURED : `LEGACY-${rate.id}`;
  return {
    id,
    version: 1,
    origin: "internal",
    tax: rate.kind === "none" ? "NONE" : "IVA",
    treatment: TREATMENT[rate.kind],
    ratePercent: rate.ratePercent,
    name: rate.label,
    label: rate.label,
    officialCode: null,
    legalBasis: null,
    sourceUrl: null,
    requiresExemptionReason: false,
    validFrom: "2000-01-01",
    validTo: null,
    status: rate.confirmed ? "active" : "confirmed",
    registerId: null,
    lastReviewed: null,
  };
}

const LEGACY_KIND = { unconfigured: "none", subject: "standard", exempt: "exempt", not_subject: "exempt" } as const;

/**
 * Regra do catálogo → taxa no formato do cálculo actual. Assim o editor aplica as
 * regras activas do Fiscal Engine sem migrar o cálculo (o passo M2 continua por autorizar).
 */
export function legacyTaxRateFromRule(rule: FiscalRule): TaxRate {
  if (rule.id === RULE_UNCONFIGURED) return NO_TAX;
  return {
    id: rule.id,
    label: rule.label,
    ratePercent: rule.ratePercent,
    kind: LEGACY_KIND[rule.treatment],
    confirmed: rule.status === "active",
    requiresExemptionReason: rule.requiresExemptionReason,
  };
}

export function legacyRuleId(taxRateId: string): string {
  return taxRateId === NO_TAX.id ? RULE_UNCONFIGURED : `LEGACY-${taxRateId}`;
}

export function lineFromLegacy(line: LineInput, key: string): FiscalLineInput {
  return {
    key,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountPercent: line.discountPercent,
    ruleId: legacyRuleId(line.taxRateId),
  };
}

/**
 * Resultado do motor → totais no formato guardado nos documentos (`DocumentTotals`). O quadro de
 * impostos sai pela ordem do motor (a da primeira linha de cada regra) e sem a regra «sem imposto».
 */
export function documentTotalsFromResult(result: FiscalResult, taxRateIdOf: (ruleId: string) => string): DocumentTotals {
  return {
    lines: result.lines.map((l) => ({ gross: l.gross, discount: l.discount, base: l.base, tax: l.tax, total: l.total })),
    subtotal: result.totals.subtotal,
    discountTotal: result.totals.discount,
    netTotal: result.totals.net,
    taxTotal: result.totals.tax,
    total: result.totals.total,
    taxes: result.byCategory.map((c) => ({
      taxRateId: taxRateIdOf(c.ruleId),
      label: c.label,
      ratePercent: c.ratePercent,
      base: c.base,
      tax: c.taxAmount,
    })),
  };
}
