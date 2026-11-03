import { test } from "node:test";
import assert from "node:assert/strict";
import { EMAIL_VALIDITY_MS, MAX_ATTEMPTS, afterFailure } from "../../src/modules/communications/email/outbox-policy.ts";

const NOW = new Date("2026-11-03T10:00:00.000Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const DAY = 24 * 3600_000;

test("uma falha passageira espera cada vez mais antes de tentar de novo", () => {
  const waits = [1, 2, 3, 4].map((attempts) => {
    const outcome = afterFailure(attempts, NOW, later(DAY), false);
    assert.equal(outcome.status, "pending");
    return outcome.status === "pending" ? outcome.nextAttemptAt.getTime() - NOW.getTime() : 0;
  });
  assert.deepEqual(waits, [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]);
});

test("desiste à última tentativa, numa recusa definitiva ou quando o link já não serve", () => {
  assert.deepEqual(afterFailure(MAX_ATTEMPTS, NOW, later(DAY), false), { status: "failed" });
  assert.deepEqual(afterFailure(1, NOW, later(DAY), true), { status: "failed" });
  // A próxima tentativa seria depois de o link de nova senha expirar.
  assert.deepEqual(afterFailure(3, NOW, later(10 * 60_000), false), { status: "failed" });
});

test("os prazos dos links seguem o que o Better Auth aceita", () => {
  assert.equal(EMAIL_VALIDITY_MS.verification, 3600_000);
  assert.equal(EMAIL_VALIDITY_MS.password_reset, 3600_000);
  assert.equal(EMAIL_VALIDITY_MS.invitation, 7 * DAY);
});
