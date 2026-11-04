import { test } from "node:test";
import assert from "node:assert/strict";
import { statusAfterSuspension } from "../../src/modules/platform-admin/domain/suspension.ts";

const d = (s: string) => new Date(s);

test("reactivar repõe o estado de antes da suspensão", () => {
  for (const status of ["trialing", "active", "past_due", "expired", "cancelled"]) {
    assert.equal(statusAfterSuspension({ previousStatus: status, previousPeriodEndsAt: d("2026-12-01"), periodEndsAt: d("2026-12-01"), hasContract: true }), status);
  }
});

test("um pagamento confirmado durante a suspensão deixa a conta activa ao reactivar", () => {
  assert.equal(statusAfterSuspension({ previousStatus: "trialing", previousPeriodEndsAt: null, periodEndsAt: d("2026-12-04"), hasContract: true }), "active");
  assert.equal(statusAfterSuspension({ previousStatus: "expired", previousPeriodEndsAt: d("2026-10-01"), periodEndsAt: d("2026-12-04"), hasContract: true }), "active");
  assert.equal(statusAfterSuspension({ previousStatus: "cancelled", previousPeriodEndsAt: d("2026-11-20"), periodEndsAt: d("2027-01-20"), hasContract: true }), "active");
});

test("estado anterior desconhecido: activa com contrato, senão volta ao trial (que as datas podem dar por terminado)", () => {
  assert.equal(statusAfterSuspension({ previousStatus: "x", previousPeriodEndsAt: null, periodEndsAt: null, hasContract: false }), "trialing");
  assert.equal(statusAfterSuspension({ previousStatus: "suspended", previousPeriodEndsAt: d("2026-12-01"), periodEndsAt: d("2026-12-01"), hasContract: true }), "active");
});
