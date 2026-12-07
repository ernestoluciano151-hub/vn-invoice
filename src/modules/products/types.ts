import type { OperationType } from "../agt/mapping/operation-types.ts";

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
  /**
   * Tipo de operação da AGT (`operationType`, AGT-DOC-09). Sugerido pelo tipo do item (TB ou SG) e escolhido
   * pelo utilizador; copiado para cada linha do documento. Os itens antigos não o têm (a linha recebe a sugestão).
   */
  operationType?: OperationType;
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
