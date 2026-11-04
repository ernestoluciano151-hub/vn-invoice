import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePromo } from "../../src/modules/platform-admin/domain/promo.ts";

const now = new Date("2026-11-04T12:00:00Z");
const base = { code: " natal-25 ", percent: "25", validFrom: "2026-12-01", validUntil: "2026-12-31", maxUses: "100", maxUsesPerTenant: "1", firstPurchaseOnly: true, planCodes: ["START", "PRO"], durations: ["MONTHLY"] };

test("normaliza o código e fecha o último dia em Luanda", () => {
  const r = validatePromo(base, now);
  assert.ok(r.ok);
  assert.equal(r.data.code, "NATAL-25");
  assert.equal(r.data.validFrom.toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(r.data.validUntil.toISOString(), "2026-12-31T23:00:00.000Z");
  assert.equal(r.data.percent, 25);
});

test("só as percentagens decididas (D-21) e só os planos de venda directa", () => {
  assert.equal(validatePromo({ ...base, percent: "20" }, now).ok, false);
  assert.equal(validatePromo({ ...base, planCodes: ["ENTERPRISE"] }, now).ok, false);
  assert.equal(validatePromo({ ...base, durations: [] }, now).ok, false);
});

test("datas e utilizações coerentes", () => {
  assert.equal(validatePromo({ ...base, validUntil: "2026-11-30" }, now).ok, false);
  assert.equal(validatePromo({ ...base, validFrom: "2026-10-01", validUntil: "2026-10-31" }, now).ok, false);
  assert.equal(validatePromo({ ...base, validFrom: "2026-02-30" }, now).ok, false);
  assert.equal(validatePromo({ ...base, maxUsesPerTenant: "200" }, now).ok, false);
  assert.equal(validatePromo({ ...base, maxUses: "0" }, now).ok, false);
  assert.equal(validatePromo({ ...base, code: "AB" }, now).ok, false);
});
