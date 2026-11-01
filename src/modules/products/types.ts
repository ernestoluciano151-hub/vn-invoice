export type ItemUnitKind = "service" | "unit";
export type ItemRetention = "none" | "apply";

export type CatalogItem = {
  id: string;
  code: string;
  type: "product" | "service";
  name: string;
  unit: string;
  /** Decimal canónico. */
  unitPrice: string;
  /**
   * Configuração fiscal DECLARADA pelo utilizador no cadastro (Fiscal Engine):
   * regra (ex.: IVA-RATE-01, IVA-ISENTO) e, se isento, o código oficial AGT do motivo.
   */
  taxRuleId?: string;
  exemptionCode?: string | null;
  /** Retenção na fonte: registada; aplicação na factura por implementar. */
  retention?: ItemRetention;
  createdAt?: string;
  updatedAt?: string;
  /**
   * Informação fiscal vinda de outro sistema (ex.: importação do FactPlus).
   * Só informativa: NÃO é aplicada aos cálculos (P-LEG-03, P-AGT-07).
   */
  importedTaxNote?: string;
  importedExemptionNote?: string;
  source?: "demo" | "factplus-import" | "local";
};
