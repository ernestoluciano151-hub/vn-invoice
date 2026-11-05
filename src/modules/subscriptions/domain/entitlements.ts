/**
 * O que uma empresa pode fazer agora: estado efectivo, limites e acessos. Puro, sem I/O.
 * Em trial valem os limites do trial; com contrato, os do retrato congelado no contrato (doc. 04 §4.9).
 */
import type { PlanLimits } from "../../plans/domain/catalog.ts";
import type { Duration } from "../../plans/domain/catalog.ts";
import { renewalNoticeDays, TRIAL_BANNER_DAYS } from "../config/policy.ts";
import { accessFor, daysLeft, effectiveStatus, graceEndsAt, type Access, type SubscriptionDates, type SubscriptionStatus } from "./status.ts";
import { QUOTA_REACHED, SUBSCRIPTION_EXPIRED, SUBSCRIPTION_SUSPENDED } from "./messages.ts";

export type Entitlements = {
  status: SubscriptionStatus;
  /** Gravado na base; difere do efectivo enquanto a tarefa agendada não passa. */
  storedStatus: SubscriptionStatus;
  limits: PlanLimits;
  access: Access;
  trialEndsAt: Date;
  periodEndsAt: Date | null;
  /** Dias até ao fim do trial ou do período pago (0 quando já passou). */
  daysLeft: number;
  /** Com contrato: a partir de quantos dias do fim se lembra a renovação. */
  renewalNoticeFrom: number | null;
};

export function resolveEntitlements(input: {
  subscription: SubscriptionDates;
  /** Retrato do contrato em vigor; nulo durante o trial. */
  contractLimits: PlanLimits | null;
  /** Duração do contrato em vigor; nula durante o trial. */
  contractDuration?: Duration | null;
  trialLimits: PlanLimits;
  now: Date;
}): Entitlements {
  const { subscription, contractLimits, trialLimits, now } = input;
  const status = effectiveStatus(subscription, now);
  const limits = contractLimits ?? trialLimits;
  // Em atraso, conta-se o que falta da tolerância; de resto, o que falta do trial ou do período pago.
  const end = subscription.periodEndsAt ? (status === "past_due" ? graceEndsAt(subscription.periodEndsAt) : subscription.periodEndsAt) : subscription.trialEndsAt;
  return {
    status,
    storedStatus: subscription.status,
    limits,
    access: accessFor(status),
    trialEndsAt: subscription.trialEndsAt,
    periodEndsAt: subscription.periodEndsAt,
    daysLeft: daysLeft(end, now),
    renewalNoticeFrom: input.contractDuration ? Math.max(...renewalNoticeDays(input.contractDuration)) : null,
  };
}

/** Frase da recusa quando o acesso está fechado; `null` quando está aberto. */
export function closedReason(e: Pick<Entitlements, "status" | "access">): string | null {
  if (e.access.operate) return null;
  return e.status === "suspended" ? SUBSCRIPTION_SUSPENDED : SUBSCRIPTION_EXPIRED;
}

export { QUOTA_REACHED };

export type Banner = { tone: "info" | "warning" | "danger"; kind: "trial_ending" | "renewal_due" | "past_due" | "expired" | "suspended"; days: number };

/** Faixa no topo da app: só quando há alguma coisa a fazer. */
export function bannerFor(e: Entitlements): Banner | null {
  if (e.status === "trialing") return e.daysLeft <= TRIAL_BANNER_DAYS ? { tone: e.daysLeft <= 3 ? "warning" : "info", kind: "trial_ending", days: e.daysLeft } : null;
  if (e.status === "active" && e.renewalNoticeFrom !== null && e.daysLeft <= e.renewalNoticeFrom) {
    return { tone: e.daysLeft <= 3 ? "warning" : "info", kind: "renewal_due", days: e.daysLeft };
  }
  if (e.status === "past_due") return { tone: "warning", kind: "past_due", days: e.daysLeft };
  if (e.status === "expired") return { tone: "danger", kind: "expired", days: 0 };
  if (e.status === "suspended") return { tone: "danger", kind: "suspended", days: 0 };
  return null;
}
