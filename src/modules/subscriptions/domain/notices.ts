/**
 * Avisos por email (doc. 04 §5 e §6). Puro, sem I/O. Cada aviso sai uma só vez; se a tarefa falhar dias,
 * sai apenas o mais recente.
 * - Trial: a 15, 7, 3 e 1 dia do fim e quando termina (a conta fica pausada).
 * - Renovação do período pago: a 15, 7, 3 e 1 dia do fim (7, 3 e 1 no START), quando entra em atraso e quando
 *   fica pausada. Estes repetem-se em cada contrato, por isso a chave leva o contrato.
 */
import { renewalNoticeDays, TRIAL_NOTICE_DAYS } from "../config/policy.ts";
import type { Duration } from "../../plans/domain/catalog.ts";
import { daysLeft } from "./status.ts";

export type TrialNoticeKind = `trial_ends_in_${(typeof TRIAL_NOTICE_DAYS)[number]}` | "trial_ended";
export type RenewalNoticeKind = "renewal_ends_in_15" | "renewal_ends_in_7" | "renewal_ends_in_3" | "renewal_ends_in_1" | "renewal_past_due" | "renewal_paused";

/** O aviso de um dos dias marcados que ainda falta, ou nenhum se um mais próximo do fim já saiu. */
function countdown<K extends string>(end: Date, now: Date, marks: readonly number[], prefix: string, sent: ReadonlySet<string>): K | null {
  const left = daysLeft(end, now);
  const mark = [...marks].sort((a, b) => a - b).find((d) => left <= d);
  if (mark === undefined) return null;
  if (marks.some((d) => d <= mark && sent.has(`${prefix}${d}`))) return null;
  return `${prefix}${mark}` as K;
}

export function dueTrialNotice(input: { trialEndsAt: Date; status: "trialing" | "expired"; now: Date; sent: ReadonlySet<string> }): TrialNoticeKind | null {
  const { trialEndsAt, status, now, sent } = input;
  if (status === "expired" || now >= trialEndsAt) return sent.has("trial_ended") ? null : "trial_ended";
  return countdown<TrialNoticeKind>(trialEndsAt, now, TRIAL_NOTICE_DAYS, "trial_ends_in_", sent);
}

/** `sent` são os avisos já enviados para este contrato. */
export function dueRenewalNotice(input: {
  periodEndsAt: Date;
  duration: Duration;
  status: "active" | "past_due" | "expired";
  now: Date;
  sent: ReadonlySet<string>;
}): RenewalNoticeKind | null {
  const { periodEndsAt, duration, status, now, sent } = input;
  if (status === "expired") return sent.has("renewal_paused") ? null : "renewal_paused";
  if (status === "past_due" || now >= periodEndsAt) return sent.has("renewal_past_due") || sent.has("renewal_paused") ? null : "renewal_past_due";
  return countdown<RenewalNoticeKind>(periodEndsAt, now, renewalNoticeDays(duration), "renewal_ends_in_", sent);
}
