import Decimal from "decimal.js";

/**
 * Catálogo de planos (docs/consolidacao/04-planos-e-subscricoes.md).
 * Regras decididas a 01/11/2026 (D-01, D-02):
 * - o START é o único plano mensal;
 * - ESSENCIAL, PRO e MAX só existem em Trimestral, Semestral e Anual;
 * - o ENTERPRISE não tem preço público;
 * - os limites são do nível e não mudam com a duração.
 */
export type PlanCode = "START" | "ESSENCIAL" | "PRO" | "MAX" | "ENTERPRISE";
export type Duration = "MONTHLY" | "QUARTERLY" | "SEMIANNUAL" | "ANNUAL";

export const DURATIONS: readonly Duration[] = ["MONTHLY", "QUARTERLY", "SEMIANNUAL", "ANNUAL"];
export const DURATION_MONTHS: Record<Duration, number> = { MONTHLY: 1, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12 };

export const ALLOWED_DURATIONS: Record<PlanCode, readonly Duration[]> = {
  START: ["MONTHLY"],
  ESSENCIAL: ["QUARTERLY", "SEMIANNUAL", "ANNUAL"],
  PRO: ["QUARTERLY", "SEMIANNUAL", "ANNUAL"],
  MAX: ["QUARTERLY", "SEMIANNUAL", "ANNUAL"],
  ENTERPRISE: [],
};

export type PlanLimits = { users: number; documentsPerMonth: number };

/** Limites válidos, tal como vêm da base de dados (JSON). */
export function isPlanLimits(value: unknown): value is PlanLimits {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<PlanLimits>;
  return Number.isInteger(v.users) && (v.users ?? 0) >= 1 && Number.isInteger(v.documentsPerMonth) && (v.documentsPerMonth ?? 0) >= 1;
}

export type CatalogPlan = {
  code: PlanCode;
  name: string;
  /** Preço total de cada duração, em string canónica. */
  prices: Partial<Record<Duration, string>>;
  /** `null` no ENTERPRISE: limites por contrato. */
  limits: PlanLimits | null;
};

export type PlanCatalog = {
  version: number;
  status: "draft" | "published";
  decidedAt: string;
  plans: readonly CatalogPlan[];
};

/** Erros de coerência do catálogo. Vazio = válido. */
export function validateCatalog(catalog: PlanCatalog): string[] {
  const errors: string[] = [];
  const seen = new Set<PlanCode>();
  for (const plan of catalog.plans) {
    if (seen.has(plan.code)) errors.push(`${plan.code}: nível repetido`);
    seen.add(plan.code);

    const durations = Object.keys(plan.prices) as Duration[];
    for (const d of durations) {
      if (!ALLOWED_DURATIONS[plan.code].includes(d)) errors.push(`${plan.code}: duração ${d} não permitida`);
      const price = plan.prices[d];
      if (!price || !isPositive(price)) errors.push(`${plan.code}: preço ${d} inválido`);
    }
    for (const d of ALLOWED_DURATIONS[plan.code]) {
      if (!plan.prices[d]) errors.push(`${plan.code}: falta o preço ${d}`);
    }

    if (plan.code === "ENTERPRISE") {
      if (plan.limits) errors.push("ENTERPRISE: limites são por contrato");
    } else if (!plan.limits || !(plan.limits.users >= 1) || !(plan.limits.documentsPerMonth >= 1)) {
      errors.push(`${plan.code}: limites inválidos`);
    }
  }
  return errors;
}

/** Níveis com preço nesta duração, mais o ENTERPRISE (sempre visível). */
export function plansForDuration(catalog: PlanCatalog, duration: Duration): CatalogPlan[] {
  return catalog.plans.filter((p) => p.code === "ENTERPRISE" || p.prices[duration] !== undefined);
}

/** Equivalente mensal, arredondado às unidades de Kz (só informativo). */
export function monthlyEquivalent(price: string, duration: Duration): string {
  return new Decimal(price).div(DURATION_MONTHS[duration]).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
}

/** Poupança em % face a pagar o mesmo tempo em trimestres. `null` quando não se aplica. */
export function savingsVsQuarterly(plan: CatalogPlan, duration: Duration): number | null {
  const quarterly = plan.prices.QUARTERLY;
  const price = plan.prices[duration];
  if (!quarterly || !price || (duration !== "SEMIANNUAL" && duration !== "ANNUAL")) return null;
  const baseline = new Decimal(quarterly).times(DURATION_MONTHS[duration] / 3);
  return new Decimal(1).minus(new Decimal(price).div(baseline)).times(100).toDecimalPlaces(2).toNumber();
}

function isPositive(value: string): boolean {
  try {
    return new Decimal(value).gt(0);
  } catch {
    return false;
  }
}
