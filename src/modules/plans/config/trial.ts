import type { PlanCatalog, PlanCode, PlanLimits } from "../domain/catalog.ts";

/**
 * Trial (D-08, decidido a 03/11/2026, docs/consolidacao/04 §5): 30 dias a contar da criação da empresa,
 * com os limites do PRO. Os números dos limites vêm do catálogo na base de dados, nunca do código.
 */
export const TRIAL_PLAN_CODE: PlanCode = "PRO";
export const TRIAL_DAYS = 30;

export function trialLimits(catalog: PlanCatalog): PlanLimits {
  const limits = catalog.plans.find((p) => p.code === TRIAL_PLAN_CODE)?.limits;
  if (!limits) throw new Error(`O catálogo não tem limites para ${TRIAL_PLAN_CODE}.`);
  return limits;
}
