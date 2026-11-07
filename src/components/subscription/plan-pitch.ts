import type { CatalogPlan } from "@/modules/plans/domain/catalog";

/** Para quem é cada plano, na voz do cliente. Sem números: os limites vêm do catálogo. Na app e na apresentação. */
export const PLAN_PITCH: Partial<Record<CatalogPlan["code"], string>> = {
  START: "Comece hoje a passar facturas com aspecto profissional, sem compromisso nem fidelização.",
  ESSENCIAL: "O seu negócio já não cabe num caderno. Tenha clientes, facturas e o que falta receber organizados num só sítio.",
  PRO: "A sua equipa factura todos os dias? Trabalhem em conjunto e deixem de ficar sem documentos a meio do mês.",
  MAX: "Para empresas com muito movimento. Mais pessoas a facturar e margem folgada para os meses mais fortes.",
};

/**
 * Impostos nos preços (D-04, respondido a 05/11/2026): sem IVA, porque a Versão de Negócios está no regime de
 * exclusão, e com o Imposto do Selo incluído. Texto para aprovar pelo responsável antes de publicar.
 */
export const PRICE_TAX_NOTE =
  "Os preços são finais, em kwanzas. Não acresce IVA, porque a Versão de Negócios está no regime de exclusão, e o Imposto do Selo já está incluído.";
