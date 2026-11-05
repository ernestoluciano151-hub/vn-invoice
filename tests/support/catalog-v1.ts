import type { PlanCatalog } from "../../src/modules/plans/domain/catalog.ts";

/**
 * Referência dos testes: a matriz decidida pelo responsável a 01/11/2026 (docs/consolidacao/04 §2), tal como
 * a migração `subscriptions` a gravou na base de dados (versão 1, rascunho até ao D-04). A aplicação lê o
 * catálogo só da base; o teste de integração do catálogo confirma que a base e esta referência coincidem.
 * Descontos: Semestral −5% e Anual −10%, ambos sobre o trimestral.
 */
export const DRAFT_PLAN_CATALOG: PlanCatalog = {
  version: 1,
  status: "draft",
  decidedAt: "2026-11-01",
  plans: [
    { code: "START", name: "Start", prices: { MONTHLY: "6500" }, limits: { users: 1, documentsPerMonth: 5 } },
    {
      code: "ESSENCIAL",
      name: "Essencial",
      prices: { QUARTERLY: "20000", SEMIANNUAL: "38000", ANNUAL: "72000" },
      limits: { users: 2, documentsPerMonth: 50 },
    },
    {
      code: "PRO",
      name: "Pro",
      prices: { QUARTERLY: "24000", SEMIANNUAL: "45600", ANNUAL: "86400" },
      limits: { users: 4, documentsPerMonth: 200 },
    },
    {
      code: "MAX",
      name: "Max",
      prices: { QUARTERLY: "30000", SEMIANNUAL: "57000", ANNUAL: "108000" },
      limits: { users: 8, documentsPerMonth: 500 },
    },
    { code: "ENTERPRISE", name: "Enterprise", prices: {}, limits: null },
  ],
};
