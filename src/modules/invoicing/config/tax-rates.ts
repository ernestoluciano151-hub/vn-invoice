/**
 * Arquitectura fiscal configurável.
 *
 * IMPORTANTE: nenhuma taxa, isenção ou retenção angolana está confirmada nesta
 * fase. Não inventamos valores nem artigos legais. A única entrada disponível é
 * "sem imposto", que não faz qualquer afirmação fiscal. As taxas reais serão
 * criadas por empresa (tabela `tax_rates`) quando os requisitos forem
 * validados — ver docs/compliance/REGISTO_DE_CONFORMIDADE.md (P-LEG-03).
 */
export type TaxRateKind = "standard" | "exempt" | "none";

export type TaxRate = {
  id: string;
  label: string;
  /** Percentagem como decimal canónico, ex.: "14" ou "0". */
  ratePercent: string;
  kind: TaxRateKind;
  /** Só taxas confirmadas podem ser seleccionadas para emissão. */
  confirmed: boolean;
  exemptionReason?: string;
  /** A linha tem de indicar o motivo de isenção (código oficial AGT). */
  requiresExemptionReason?: boolean;
};

export const NO_TAX: TaxRate = {
  id: "none",
  label: "Sem imposto (regime fiscal por configurar)",
  ratePercent: "0",
  kind: "none",
  confirmed: true,
};

/** Taxas activas da empresa. Até à Fase 3 vêm desta lista; depois, da base de dados. */
export const CONFIGURED_TAX_RATES: readonly TaxRate[] = [NO_TAX];

export const FISCAL_REGIME_CONFIGURED = CONFIGURED_TAX_RATES.some(
  (r) => r.kind !== "none" && r.confirmed,
);
