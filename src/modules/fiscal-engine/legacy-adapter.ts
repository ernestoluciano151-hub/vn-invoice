/**
 * Ponte entre o modelo antigo (TaxRate / LineInput de invoicing) e o Fiscal Engine.
 * Usada nos testes de equivalência e, depois de autorizada, na migração (passo M2).
 */
import type { TaxRate } from "../invoicing/config/tax-rates.ts";
import type { LineInput } from "../invoicing/domain/calculate.ts";
import { NO_TAX } from "../invoicing/config/tax-rates.ts";
import { RULE_UNCONFIGURED } from "./catalog/catalog-v1.ts";
import type { FiscalLineInput, FiscalRule } from "./domain/types.ts";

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
