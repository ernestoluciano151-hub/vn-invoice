import type { PlanCatalog, PlanCode, PlanLimits } from "../domain/catalog.ts";
import { DRAFT_PLAN_CATALOG } from "./draft-catalog.ts";

/**
 * Limites do trial: os do PRO (proposta D-08, docs/consolidacao/04 §5). Até existirem assinaturas (Fase 4)
 * todas as empresas estão em trial, por isso são estes os limites aplicados. Os números vêm do catálogo,
 * nunca do código.
 */
export const TRIAL_PLAN_CODE: PlanCode = "PRO";

export function trialLimits(catalog: PlanCatalog = DRAFT_PLAN_CATALOG): PlanLimits {
  const limits = catalog.plans.find((p) => p.code === TRIAL_PLAN_CODE)?.limits;
  if (!limits) throw new Error(`O catálogo não tem limites para ${TRIAL_PLAN_CODE}.`);
  return limits;
}
