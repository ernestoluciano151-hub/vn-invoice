/**
 * Pedidos de plano: compra, renovação e upgrade (docs/consolidacao/04 §6, decidido a 03/11/2026). Puro.
 *
 * - O preço é o do dia do pedido e fica congelado.
 * - Upgrade (nível acima, ou o mesmo nível com mais meses, com duração igual ou maior) é imediato: os dias
 *   que faltam do plano em vigor convertem-se em desconto no novo.
 * - Qualquer outra mudança (nível abaixo ou menos meses) fica para a renovação: o novo plano começa quando
 *   o actual acaba. Ninguém é retirado da equipa; a quota do mês segue o limite novo.
 * - Códigos promocionais nunca se juntam ao desconto dos dias que faltam, nem servem para o ENTERPRISE.
 * - Quem paga durante o trial passa logo para o plano: o trial termina no pagamento.
 * - O contrato só nasce do pagamento recebido pela EasyPay e comunicado ao servidor (Fase 5).
 */
import Decimal from "decimal.js";
import { DURATION_MONTHS, type Duration, type PlanCode } from "../../plans/domain/catalog.ts";
import { ORDER_VALID_HOURS, PROMO_PERCENTS, SETTLEMENT_GRACE_MINUTES } from "../config/policy.ts";
import { SUBSCRIPTION_SUSPENDED } from "./messages.ts";
import { graceEndsAt, type SubscriptionStatus } from "./status.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export type OrderKind = "purchase" | "renewal" | "upgrade";
export type OrderStatus = "pending" | "cancelled" | "expired" | "paid";
export type SelfServicePlan = Exclude<PlanCode, "ENTERPRISE">;

/** Ordem dos níveis; o ENTERPRISE não se compra na app. */
export const PLAN_RANK: Record<SelfServicePlan, number> = { START: 1, ESSENCIAL: 2, PRO: 3, MAX: 4 };

export function isSelfServicePlan(value: unknown): value is SelfServicePlan {
  return typeof value === "string" && Object.hasOwn(PLAN_RANK, value);
}

export const ORDER_MESSAGES = {
  enterprise: "O Enterprise é acertado com a nossa equipa. Fale connosco em Ajuda e suporte.",
  notForSale: "Este plano ainda não está à venda. Os preços estão a ser confirmados.",
  pendingExists: "Já tem um pedido por pagar. Pague a referência dele ou, se ainda não tiver referência, cancele-o primeiro.",
  confirmingPrevious: `A referência do pedido anterior acabou de expirar. Estamos a confirmar com a EasyPay se foi paga; pode fazer outro pedido daqui a ${SETTLEMENT_GRACE_MINUTES} minutos.`,
  cannotQuote: "Este pedido não pode ser calculado automaticamente. Fale connosco em Ajuda e suporte.",
  promoInvalid: "Este código não é válido ou já terminou.",
  promoWithUpgrade: "Os códigos promocionais não se juntam ao desconto dos dias que faltam do plano actual.",
  promoNotEligible: "Este código não serve para o plano ou a duração que escolheu.",
  promoFirstPurchase: "Este código é só para a primeira subscrição da empresa.",
  promoExhausted: "Este código já chegou ao limite de utilizações.",
  promoUsedByTenant: "Esta empresa já usou este código.",
} as const;

export type CurrentContract = {
  id: string;
  planCode: PlanCode;
  duration: Duration;
  startsAt: Date;
  endsAt: Date;
  /** Valor efectivamente pago, em string canónica. */
  paidAmount: string;
};

/**
 * Que pedido é este. Sem contrato em vigor (trial, conta pausada) é uma compra; com o período pago a
 * decorrer, upgrade ou renovação; em atraso, só renovação (não há dias por usar).
 */
export function orderKind(input: {
  status: SubscriptionStatus;
  current: CurrentContract | null;
  target: { planCode: PlanCode; duration: Duration };
}): { ok: true; kind: OrderKind } | { ok: false; error: string } {
  const { status, current, target } = input;
  if (status === "suspended") return { ok: false, error: SUBSCRIPTION_SUSPENDED };
  if (!isSelfServicePlan(target.planCode)) return { ok: false, error: ORDER_MESSAGES.enterprise };
  if (!current || status === "trialing" || status === "expired") return { ok: true, kind: "purchase" };
  if (status === "past_due") return { ok: true, kind: "renewal" };
  return { ok: true, kind: isUpgrade(current, target) ? "upgrade" : "renewal" };
}

/** Nível igual ou acima e duração igual ou maior, sem ser o mesmo plano. */
export function isUpgrade(current: { planCode: PlanCode; duration: Duration }, target: { planCode: PlanCode; duration: Duration }): boolean {
  if (!isSelfServicePlan(current.planCode) || !isSelfServicePlan(target.planCode)) return false;
  const level = PLAN_RANK[target.planCode] - PLAN_RANK[current.planCode];
  const months = DURATION_MONTHS[target.duration] - DURATION_MONTHS[current.duration];
  return level >= 0 && months >= 0 && level + months > 0;
}

/**
 * Os dias que faltam do contrato em vigor, convertidos em desconto: valor pago × dias que faltam ÷ dias do
 * contrato, arredondado aos Kz para baixo. Só dias inteiros contam.
 */
export function remainingDaysDiscount(current: CurrentContract, now: Date): { remainingDays: number; totalDays: number; amount: string } {
  const totalDays = Math.max(1, Math.round((current.endsAt.getTime() - current.startsAt.getTime()) / DAY_MS));
  const remainingDays = Math.min(totalDays, Math.max(0, Math.floor((current.endsAt.getTime() - now.getTime()) / DAY_MS)));
  const amount = new Decimal(current.paidAmount).times(remainingDays).div(totalDays).toDecimalPlaces(0, Decimal.ROUND_DOWN);
  return { remainingDays, totalDays, amount: amount.toFixed(2) };
}

export type PromoRule = {
  id: string;
  code: string;
  percent: number;
  validFrom: Date;
  validUntil: Date;
  maxUses: number;
  maxUsesPerTenant: number;
  firstPurchaseOnly: boolean;
  planCodes: readonly string[];
  durations: readonly string[];
  active: boolean;
};

/** Código escrito pela pessoa, normalizado (maiúsculas, sem espaços). */
export function normalizePromoCode(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase().replace(/\s+/g, "") : "";
}

/** Porque é que este código não serve aqui; `null` quando serve. */
export function promoRefusal(
  promo: PromoRule | null,
  ctx: { now: Date; kind: OrderKind; planCode: PlanCode; duration: Duration; firstPurchase: boolean; uses: number; usesByTenant: number },
): string | null {
  if (!promo || !promo.active || ctx.now < promo.validFrom || ctx.now >= promo.validUntil) return ORDER_MESSAGES.promoInvalid;
  if (!(PROMO_PERCENTS as readonly number[]).includes(promo.percent)) return ORDER_MESSAGES.promoInvalid;
  if (ctx.kind === "upgrade") return ORDER_MESSAGES.promoWithUpgrade;
  if (!isSelfServicePlan(ctx.planCode) || !promo.planCodes.includes(ctx.planCode) || !promo.durations.includes(ctx.duration)) {
    return ORDER_MESSAGES.promoNotEligible;
  }
  if (promo.firstPurchaseOnly && !ctx.firstPurchase) return ORDER_MESSAGES.promoFirstPurchase;
  if (ctx.usesByTenant >= promo.maxUsesPerTenant) return ORDER_MESSAGES.promoUsedByTenant;
  if (ctx.uses >= promo.maxUses) return ORDER_MESSAGES.promoExhausted;
  return null;
}

export type OrderQuote = {
  kind: OrderKind;
  planCode: SelfServicePlan;
  duration: Duration;
  baseAmount: string;
  daysDiscount: string;
  remainingDays: number | null;
  totalDays: number | null;
  promo: { id: string; code: string; percent: number } | null;
  promoDiscount: string;
  amountDue: string;
  currentContractId: string | null;
  /** Quando começa o novo período, se for pago a tempo. */
  startsOn: "payment" | "period_end";
};

/** Valor a pagar: preço do dia menos o desconto que se aplica (nunca os dois). */
export function quoteOrder(input: {
  kind: OrderKind;
  status: SubscriptionStatus;
  planCode: SelfServicePlan;
  duration: Duration;
  price: string;
  current: CurrentContract | null;
  promo: PromoRule | null;
  now: Date;
}): { ok: true; quote: OrderQuote } | { ok: false; error: string } {
  const base = new Decimal(input.price);
  if (!base.gt(0)) return { ok: false, error: ORDER_MESSAGES.notForSale };

  let daysDiscount = new Decimal(0);
  let remainingDays: number | null = null;
  let totalDays: number | null = null;
  if (input.kind === "upgrade") {
    if (!input.current) return { ok: false, error: ORDER_MESSAGES.cannotQuote };
    const credit = remainingDaysDiscount(input.current, input.now);
    daysDiscount = new Decimal(credit.amount);
    remainingDays = credit.remainingDays;
    totalDays = credit.totalDays;
  }
  const promoDiscount = input.promo ? base.times(input.promo.percent).div(100).toDecimalPlaces(0, Decimal.ROUND_DOWN) : new Decimal(0);
  const amountDue = base.minus(daysDiscount).minus(promoDiscount);
  if (!amountDue.gt(0)) return { ok: false, error: ORDER_MESSAGES.cannotQuote };

  return {
    ok: true,
    quote: {
      kind: input.kind,
      planCode: input.planCode,
      duration: input.duration,
      baseAmount: base.toFixed(2),
      daysDiscount: daysDiscount.toFixed(2),
      remainingDays,
      totalDays,
      promo: input.promo ? { id: input.promo.id, code: input.promo.code, percent: input.promo.percent } : null,
      promoDiscount: promoDiscount.toFixed(2),
      amountDue: amountDue.toFixed(2),
      currentContractId: input.kind === "purchase" ? null : (input.current?.id ?? null),
      startsOn: input.kind === "renewal" ? "period_end" : "payment",
    },
  };
}

/**
 * Até quando o pedido espera pelo pagamento: o prazo da referência, gerada com o pedido (24 horas). Uma
 * renovação nunca passa do momento em que a conta pausa, que sem tolerância é o fim do período pago (depois
 * disso já não há período para continuar e é uma compra nova).
 */
export function orderExpiresAt(kind: OrderKind, now: Date, periodEndsAt: Date | null): Date {
  const reference = new Date(now.getTime() + ORDER_VALID_HOURS * HOUR_MS);
  if (kind === "renewal" && periodEndsAt) {
    const pause = graceEndsAt(periodEndsAt);
    return pause < reference ? pause : reference;
  }
  return reference;
}

/** Pedido por pagar que já passou do prazo conta como expirado, mesmo antes da tarefa agendada. */
export function effectiveOrderStatus(order: { status: OrderStatus; expiresAt: Date }, now: Date): OrderStatus {
  return order.status === "pending" && now >= order.expiresAt ? "expired" : order.status;
}

/**
 * Período do contrato que nasce do pagamento (Fase 5). Compra e upgrade começam no dia do pagamento: quem paga
 * durante o trial passa logo para o plano e o trial termina (decisão do responsável, 03/11/2026; está nos
 * Termos); o contrato antigo de um upgrade fica para trás. A renovação começa no fim do período actual.
 */
export function contractPeriod(input: { kind: OrderKind; duration: Duration; paidAt: Date; periodEndsAt: Date | null }): { startsAt: Date; endsAt: Date } {
  const startsAt = input.kind === "renewal" && input.periodEndsAt ? input.periodEndsAt : input.paidAt;
  return { startsAt, endsAt: addMonths(startsAt, DURATION_MONTHS[input.duration]) };
}

/** Soma meses de calendário; no fim do mês fica no último dia do mês de chegada (31/01 + 1 = 28 ou 29/02). */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}
