/**
 * Criação de códigos promocionais no backoffice (doc. 03 §3.4, D-21). Puro, sem I/O. As mesmas regras estão na
 * base (CHECK em promo_codes): percentagens 10, 15, 25 ou 30; só os planos de venda directa; um código nunca
 * muda, só se desactiva.
 */
import { PROMO_PERCENTS } from "../../subscriptions/config/policy.ts";

export const PROMO_PLAN_CODES = ["START", "ESSENCIAL", "PRO", "MAX"] as const;
export const PROMO_DURATIONS = ["MONTHLY", "QUARTERLY", "SEMIANNUAL", "ANNUAL"] as const;

export type PromoInput = {
  code: unknown;
  percent: unknown;
  validFrom: unknown;
  validUntil: unknown;
  maxUses: unknown;
  maxUsesPerTenant: unknown;
  firstPurchaseOnly: unknown;
  planCodes: unknown;
  durations: unknown;
};

export type PromoData = {
  code: string;
  percent: number;
  validFrom: Date;
  validUntil: Date;
  maxUses: number;
  maxUsesPerTenant: number;
  firstPurchaseOnly: boolean;
  planCodes: string[];
  durations: string[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Início do dia em Luanda (UTC+1, sem hora de Verão). */
function luandaDayStart(value: string): Date | null {
  if (!DAY.test(value)) return null;
  // Recusa dias que não existem (ex.: 2026-02-30, que o Date passaria para Março).
  const noon = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(noon.getTime()) || noon.toISOString().slice(0, 10) !== value) return null;
  return new Date(`${value}T00:00:00+01:00`);
}

function wholeNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
  return Number.isInteger(n) ? n : null;
}

/** Valida e normaliza. O último dia é inclusivo: o código vale até ao fim desse dia em Luanda. */
export function validatePromo(input: PromoInput, now: Date): { ok: true; data: PromoData } | { ok: false; error: string } {
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase().replace(/\s+/g, "") : "";
  if (!/^[A-Z0-9][A-Z0-9-]{3,31}$/.test(code)) return { ok: false, error: "O código tem de ter entre 4 e 32 letras, números ou hífenes, a começar por letra ou número." };
  const percent = wholeNumber(input.percent);
  if (percent === null || !(PROMO_PERCENTS as readonly number[]).includes(percent)) return { ok: false, error: `A percentagem tem de ser ${PROMO_PERCENTS.join(", ")}.` };
  const from = typeof input.validFrom === "string" ? luandaDayStart(input.validFrom) : null;
  const lastDay = typeof input.validUntil === "string" ? luandaDayStart(input.validUntil) : null;
  if (!from || !lastDay) return { ok: false, error: "Indique as datas de início e de fim." };
  const until = new Date(lastDay.getTime() + 24 * 60 * 60 * 1000);
  if (until <= from) return { ok: false, error: "A data de fim tem de ser igual ou depois da de início." };
  if (until <= now) return { ok: false, error: "A data de fim já passou." };
  const maxUses = wholeNumber(input.maxUses);
  const perTenant = wholeNumber(input.maxUsesPerTenant);
  if (maxUses === null || maxUses < 1 || maxUses > 100000) return { ok: false, error: "Indique quantas vezes o código pode ser usado (pelo menos 1)." };
  if (perTenant === null || perTenant < 1 || perTenant > maxUses) return { ok: false, error: "As utilizações por empresa têm de estar entre 1 e o total." };
  const plans = Array.isArray(input.planCodes) ? [...new Set(input.planCodes.filter((p): p is string => typeof p === "string"))] : [];
  if (!plans.length || plans.some((p) => !(PROMO_PLAN_CODES as readonly string[]).includes(p))) return { ok: false, error: "Escolha pelo menos um plano." };
  const durations = Array.isArray(input.durations) ? [...new Set(input.durations.filter((d): d is string => typeof d === "string"))] : [];
  if (!durations.length || durations.some((d) => !(PROMO_DURATIONS as readonly string[]).includes(d))) return { ok: false, error: "Escolha pelo menos uma duração." };
  return {
    ok: true,
    data: { code, percent, validFrom: from, validUntil: until, maxUses, maxUsesPerTenant: perTenant, firstPurchaseOnly: input.firstPurchaseOnly === true, planCodes: plans, durations },
  };
}
