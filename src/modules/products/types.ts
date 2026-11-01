export type CatalogItem = {
  id: string;
  code: string;
  type: "product" | "service";
  name: string;
  unit: string;
  /** Decimal canónico. */
  unitPrice: string;
  /**
   * Informação fiscal vinda de outro sistema (ex.: importação do FactPlus).
   * Só informativa: NÃO é aplicada aos cálculos até as taxas/isenções serem
   * confirmadas em fonte oficial (P-LEG-03, P-AGT-07).
   */
  importedTaxNote?: string;
  importedExemptionNote?: string;
  source?: "demo" | "factplus-import";
};
