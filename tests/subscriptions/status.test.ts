// Estados, acessos, quota e avisos das subscrições (doc. 04 §4 a §6; D-03, D-08, D-13, D-20).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accessFor,
  canTransition,
  daysLeft,
  effectiveStatus,
  graceEndsAt,
  SUBSCRIPTION_STATUSES,
  trialEnd,
} from "../../src/modules/subscriptions/domain/status.ts";
import { bannerFor, closedReason, resolveEntitlements } from "../../src/modules/subscriptions/domain/entitlements.ts";
import { countsTowardQuota, quotaLeft, quotaMonth, QUOTA_DOCUMENT_TYPES } from "../../src/modules/subscriptions/domain/quota.ts";
import { dueRenewalNotice, dueTrialNotice } from "../../src/modules/subscriptions/domain/notices.ts";
import { NOTICE_MESSAGES } from "../../src/modules/subscriptions/domain/notice-messages.ts";
import { QUOTA_REACHED, SUBSCRIPTION_EXPIRED, SUBSCRIPTION_SUSPENDED } from "../../src/modules/subscriptions/domain/messages.ts";
import { GRACE_DAYS, renewalNoticeDays } from "../../src/modules/subscriptions/config/policy.ts";
import { TRIAL_DAYS } from "../../src/modules/plans/config/trial.ts";
import { todayInLuanda } from "../../src/modules/invoicing/config/commercial-terms.ts";
import { DOCUMENT_TYPES } from "../../src/modules/invoicing/config/document-types.ts";

const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);
const trial = { status: "trialing" as const, trialEndsAt: at("2026-12-03T10:00:00Z"), periodEndsAt: null };
const LIMITS = { users: 4, documentsPerMonth: 200 };

test("o trial dura 30 dias desde o início e acaba ao segundo", () => {
  const start = at("2026-11-03T10:00:00Z");
  assert.equal(trialEnd(start, TRIAL_DAYS).toISOString(), "2026-12-03T10:00:00.000Z");
  assert.equal(effectiveStatus(trial, at("2026-12-03T09:59:59Z")), "trialing");
  assert.equal(effectiveStatus(trial, at("2026-12-03T10:00:00Z")), "expired");
});

test("período pago: activo, depois 7 dias em atraso (D-13), depois expirado", () => {
  const end = at("2027-02-01T00:00:00Z");
  const sub = { status: "active" as const, trialEndsAt: at("2026-12-03T10:00:00Z"), periodEndsAt: end };
  assert.equal(GRACE_DAYS, 7);
  assert.equal(effectiveStatus(sub, at("2027-01-31T23:59:59Z")), "active");
  assert.equal(effectiveStatus(sub, end), "past_due");
  assert.equal(effectiveStatus({ ...sub, status: "past_due" }, new Date(graceEndsAt(end).getTime() - 1)), "past_due");
  assert.equal(effectiveStatus({ ...sub, status: "past_due" }, graceEndsAt(end)), "expired");
  // Cancelar mantém o acesso até ao fim do período pago, sem tolerância.
  assert.equal(effectiveStatus({ ...sub, status: "cancelled" }, at("2027-01-15T00:00:00Z")), "cancelled");
  assert.equal(effectiveStatus({ ...sub, status: "cancelled" }, end), "expired");
  // Sem data de fim, um estado pago não vale nada.
  assert.equal(effectiveStatus({ ...sub, periodEndsAt: null }, at("2027-01-01T00:00:00Z")), "expired");
  // Estados finais não mudam pelas datas.
  assert.equal(effectiveStatus({ ...sub, status: "suspended" }, at("2026-01-01T00:00:00Z")), "suspended");
  assert.equal(effectiveStatus({ ...sub, status: "expired" }, at("2026-01-01T00:00:00Z")), "expired");
});

test("expirada ou suspensa: a conta fica pausada até regularizar (D-20); nos outros estados, tudo funciona", () => {
  for (const s of SUBSCRIPTION_STATUSES) {
    assert.deepEqual(accessFor(s), { operate: !["expired", "suspended"].includes(s) }, s);
  }
  assert.match(SUBSCRIPTION_EXPIRED, /pausada até a subscrição ser regularizada/);
  assert.equal(closedReason({ status: "expired", access: accessFor("expired") }), SUBSCRIPTION_EXPIRED);
  assert.equal(closedReason({ status: "suspended", access: accessFor("suspended") }), SUBSCRIPTION_SUSPENDED);
  assert.equal(closedReason({ status: "trialing", access: accessFor("trialing") }), null);
});

test("a activação nunca nasce das datas: só transições para a frente", () => {
  assert.equal(canTransition("trialing", "expired"), true);
  assert.equal(canTransition("expired", "trialing"), false, "o trial não reinicia");
  assert.equal(canTransition("past_due", "trialing"), false);
  assert.equal(canTransition("trialing", "cancelled"), false);
  for (const s of SUBSCRIPTION_STATUSES) {
    // Nenhuma data leva a «active»: só o contrato criado pela confirmação do pagamento.
    assert.notEqual(effectiveStatus({ status: s, trialEndsAt: at("2026-12-03T00:00:00Z"), periodEndsAt: null }, at("2027-06-01T00:00:00Z")), "active");
  }
});

test("limites: os do contrato quando existe, senão os do trial", () => {
  const now = at("2026-11-10T00:00:00Z");
  const t = resolveEntitlements({ subscription: trial, contractLimits: null, trialLimits: LIMITS, now });
  assert.deepEqual(t.limits, LIMITS);
  assert.equal(t.daysLeft, 24);
  const paid = resolveEntitlements({
    subscription: { status: "active", trialEndsAt: trial.trialEndsAt, periodEndsAt: at("2027-02-10T00:00:00Z") },
    contractLimits: { users: 2, documentsPerMonth: 50 },
    trialLimits: LIMITS,
    now,
  });
  assert.deepEqual(paid.limits, { users: 2, documentsPerMonth: 50 });
  // Em atraso, os dias contam até ao fim da tolerância.
  const late = resolveEntitlements({
    subscription: { status: "active", trialEndsAt: trial.trialEndsAt, periodEndsAt: at("2026-11-09T00:00:00Z") },
    contractLimits: { users: 2, documentsPerMonth: 50 },
    trialLimits: LIMITS,
    now,
  });
  assert.equal(late.status, "past_due");
  assert.equal(late.daysLeft, 6);
});

test("a faixa só aparece quando há alguma coisa a fazer", () => {
  const e = (now: string) => resolveEntitlements({ subscription: trial, contractLimits: null, trialLimits: LIMITS, now: at(now) });
  assert.equal(bannerFor(e("2026-11-10T00:00:00Z")), null, "faltam 24 dias");
  assert.deepEqual(bannerFor(e("2026-11-20T00:00:00Z")), { tone: "info", kind: "trial_ending", days: 14 });
  assert.deepEqual(bannerFor(e("2026-12-01T00:00:00Z")), { tone: "warning", kind: "trial_ending", days: 3 });
  assert.deepEqual(bannerFor(e("2026-12-04T00:00:00Z")), { tone: "danger", kind: "expired", days: 0 });
  // Período pago: lembrete de renovação a partir de 15 dias (7 no START, que é mensal).
  const paid = (duration: "MONTHLY" | "QUARTERLY", now: string) =>
    bannerFor(
      resolveEntitlements({
        subscription: { status: "active", trialEndsAt: trial.trialEndsAt, periodEndsAt: at("2027-02-01T00:00:00Z") },
        contractLimits: LIMITS,
        contractDuration: duration,
        trialLimits: LIMITS,
        now: at(now),
      }),
    );
  assert.equal(paid("QUARTERLY", "2027-01-10T00:00:00Z"), null);
  assert.deepEqual(paid("QUARTERLY", "2027-01-20T00:00:00Z"), { tone: "info", kind: "renewal_due", days: 12 });
  assert.equal(paid("MONTHLY", "2027-01-20T00:00:00Z"), null);
  assert.deepEqual(paid("MONTHLY", "2027-01-30T00:00:00Z"), { tone: "warning", kind: "renewal_due", days: 2 });
});

test("avisos de renovação: 15, 7, 3 e 1 dia (7, 3 e 1 no START), atraso e pausa, cada um uma vez", () => {
  assert.deepEqual([...renewalNoticeDays("MONTHLY")], [7, 3, 1]);
  assert.deepEqual([...renewalNoticeDays("ANNUAL")], [15, 7, 3, 1]);
  const ends = at("2027-02-01T00:00:00Z");
  const due = (now: string, duration: "MONTHLY" | "QUARTERLY", status: "active" | "past_due" | "expired" = "active", sent: string[] = []) =>
    dueRenewalNotice({ periodEndsAt: ends, duration, status, now: at(now), sent: new Set(sent) });
  assert.equal(due("2027-01-10T00:00:00Z", "QUARTERLY"), null);
  assert.equal(due("2027-01-18T00:00:00Z", "QUARTERLY"), "renewal_ends_in_15");
  assert.equal(due("2027-01-18T00:00:00Z", "MONTHLY"), null, "no START só a partir de 7 dias");
  assert.equal(due("2027-01-26T00:00:00Z", "MONTHLY"), "renewal_ends_in_7");
  assert.equal(due("2027-01-31T12:00:00Z", "QUARTERLY", "active", ["renewal_ends_in_1"]), null);
  assert.equal(due("2027-02-02T00:00:00Z", "QUARTERLY", "past_due"), "renewal_past_due");
  assert.equal(due("2027-02-02T00:00:00Z", "QUARTERLY", "past_due", ["renewal_past_due"]), null);
  assert.equal(due("2027-02-09T00:00:00Z", "QUARTERLY", "expired", ["renewal_past_due"]), "renewal_paused");
  assert.equal(due("2027-02-09T00:00:00Z", "QUARTERLY", "expired", ["renewal_paused"]), null);
});

test("quota (D-03): contam facturas, facturas-recibo, globais, de adiantamento e notas de débito", () => {
  assert.deepEqual([...QUOTA_DOCUMENT_TYPES].sort(), ["advance_invoice", "debit_note", "global_invoice", "invoice", "invoice_receipt"]);
  for (const t of ["credit_note", "receipt", "proforma"] as const) assert.equal(countsTowardQuota(t), false, t);
  // Todos os tipos da quota existem na configuração dos documentos.
  for (const t of QUOTA_DOCUMENT_TYPES) assert.ok(DOCUMENT_TYPES.some((d) => d.code === t), t);
  assert.equal(quotaLeft({ used: 199, limit: 200 }), 1);
  assert.equal(quotaLeft({ used: 250, limit: 200 }), 0);
  assert.match(QUOTA_REACHED(200), /200 documentos/);
});

test("o mês da quota é o de Luanda, também à volta da meia-noite e na viragem do ano", () => {
  // 23:30 em Luanda no último dia do mês (UTC+1) ainda conta para esse mês.
  assert.equal(quotaMonth(todayInLuanda(at("2026-11-30T22:30:00Z"))), "2026-11");
  // 00:05 do dia 1 em Luanda já é o mês seguinte, embora em UTC ainda seja o dia anterior.
  assert.equal(quotaMonth(todayInLuanda(at("2026-11-30T23:05:00Z"))), "2026-12");
  assert.equal(quotaMonth(todayInLuanda(at("2026-12-31T23:30:00Z"))), "2027-01");
  assert.throws(() => quotaMonth("2026-13-01"));
});

test("avisos do trial: 15, 7, 3 e 1 dia antes e no fim; cada um uma vez, sem repetir os antigos", () => {
  const ends = at("2026-12-03T10:00:00Z");
  const due = (now: string, sent: string[] = [], status: "trialing" | "expired" = "trialing") =>
    dueTrialNotice({ trialEndsAt: ends, status, now: at(now), sent: new Set(sent) });
  assert.equal(due("2026-11-10T10:00:00Z"), null, "faltam 23 dias");
  assert.equal(due("2026-11-18T10:00:00Z"), "trial_ends_in_15");
  assert.equal(due("2026-11-18T10:00:00Z", ["trial_ends_in_15"]), null);
  assert.equal(due("2026-11-26T10:00:00Z", ["trial_ends_in_15"]), "trial_ends_in_7");
  // A tarefa esteve parada: sai só o mais recente.
  assert.equal(due("2026-12-02T12:00:00Z"), "trial_ends_in_1");
  assert.equal(due("2026-12-02T12:00:00Z", ["trial_ends_in_1"]), null);
  assert.equal(due("2026-11-26T10:00:00Z", ["trial_ends_in_3"]), null, "um aviso mais próximo já saiu");
  assert.equal(due("2026-12-03T10:00:00Z"), "trial_ended");
  assert.equal(due("2026-11-20T10:00:00Z", [], "expired"), "trial_ended", "trial terminado pelo NIF");
  assert.equal(due("2026-12-05T10:00:00Z", ["trial_ended"], "expired"), null);
  assert.equal(daysLeft(ends, new Date(ends.getTime() - DAY + 1)), 1);
});

test("os textos para a pessoa não têm travessões e os dos emails ficam por aprovar", () => {
  for (const text of [SUBSCRIPTION_EXPIRED, SUBSCRIPTION_SUSPENDED, QUOTA_REACHED(5)]) assert.doesNotMatch(text, /—/);
  assert.equal(Object.keys(NOTICE_MESSAGES).length, 11);
  for (const [kind, m] of Object.entries(NOTICE_MESSAGES)) {
    assert.doesNotMatch([m.subject, ...m.paragraphs].join(" "), /—/, kind);
    assert.match(m.subject, /\{empresa\}/, kind);
    // Nenhum texto sai sem a aprovação do responsável; não se nomeia o fornecedor de pagamentos.
    assert.equal(m.approved, false, kind);
    assert.doesNotMatch(m.paragraphs.join(" "), /EasyPay|AppyPay/i, kind);
    // Todos lembram que a conta pausa, ou dizem que pausou.
    assert.match([m.subject, ...m.paragraphs].join(" "), /pausa/, kind);
  }
});
