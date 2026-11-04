// Lugares de utilizador (doc. 04 §4): membros e convites pendentes contam, incluindo o proprietário.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canInviteAnother, isPendingInvitation, seatsLeft, seatsUsed } from "../../src/modules/tenancy/domain/seats.ts";
import { TRIAL_DAYS, TRIAL_PLAN_CODE, trialLimits } from "../../src/modules/plans/config/trial.ts";
import { DRAFT_PLAN_CATALOG } from "../support/catalog-v1.ts";
import { authErrorMessage } from "../../src/modules/identity/messages.ts";
import { INVITABLE_ROLES, TENANT_ROLES, TENANT_ROLE_DESCRIPTIONS } from "../../src/modules/authorization/domain/permissions.ts";

test("o trial usa os limites do PRO, lidos do catálogo (D-08)", () => {
  assert.equal(TRIAL_PLAN_CODE, "PRO");
  assert.equal(TRIAL_DAYS, 30);
  assert.deepEqual(trialLimits(DRAFT_PLAN_CATALOG), DRAFT_PLAN_CATALOG.plans.find((p) => p.code === "PRO")!.limits);
  assert.equal(trialLimits(DRAFT_PLAN_CATALOG).users, 4);
  assert.throws(() => trialLimits({ ...DRAFT_PLAN_CATALOG, plans: [] }), /PRO/);
});

test("membros e convites pendentes ocupam lugar; na fronteira já não se convida", () => {
  const usage = { members: 1, pendingInvitations: 2, limit: 4 };
  assert.equal(seatsUsed(usage), 3);
  assert.equal(seatsLeft(usage), 1);
  assert.equal(canInviteAnother(usage), true);
  assert.equal(canInviteAnother({ ...usage, pendingInvitations: 3 }), false);
  // Depois de um downgrade pode haver mais do que o limite: ninguém sai, só se bloqueiam os convites.
  assert.equal(seatsLeft({ members: 6, pendingInvitations: 0, limit: 4 }), 0);
  assert.equal(canInviteAnother({ members: 6, pendingInvitations: 0, limit: 4 }), false);
});

test("só conta o convite pendente dentro do prazo", () => {
  const now = new Date("2026-11-03T12:00:00Z");
  const later = new Date("2026-11-04T12:00:00Z");
  const earlier = new Date("2026-11-02T12:00:00Z");
  assert.equal(isPendingInvitation({ status: "pending", expiresAt: later }, now), true);
  assert.equal(isPendingInvitation({ status: "pending", expiresAt: earlier }, now), false);
  assert.equal(isPendingInvitation({ status: "canceled", expiresAt: later }, now), false);
  assert.equal(isPendingInvitation({ status: "accepted", expiresAt: later }, now), false);
});

test("os erros da equipa têm mensagem em português", () => {
  for (const code of [
    "USER_LIMIT_REACHED",
    "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED",
    "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
    "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
    "YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER",
    "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER",
    "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
    "YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER",
    "MEMBER_NOT_FOUND",
    "ROLE_NOT_ASSIGNABLE",
  ]) {
    const message = authErrorMessage({ code, status: 403 });
    assert.doesNotMatch(message, /Não foi possível concluir|confirmou o seu email/, code);
    assert.doesNotMatch(message, /—/, code);
  }
});

test("cada papel tem uma descrição curta, sem travessões; o convite nunca oferece o proprietário", () => {
  for (const role of TENANT_ROLES) {
    assert.ok(TENANT_ROLE_DESCRIPTIONS[role].length > 20, role);
    assert.doesNotMatch(TENANT_ROLE_DESCRIPTIONS[role], /—/, role);
  }
  assert.ok(!(INVITABLE_ROLES as readonly string[]).includes("owner"));
});
