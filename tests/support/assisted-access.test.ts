// Acesso assistido (D-07): a janela de 1 hora e quando conta como activa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ASSISTED_ACCESS_MINUTES, grantExpiry, isGrantActive } from "../../src/modules/support/domain/assisted-access.ts";

test("a autorização dura 1 hora e acaba ao terminar ou ao fim da hora", () => {
  const now = new Date("2026-11-05T10:00:00Z");
  assert.equal(ASSISTED_ACCESS_MINUTES, 60);
  const expiresAt = grantExpiry(now);
  assert.equal(expiresAt.toISOString(), "2026-11-05T11:00:00.000Z");
  assert.equal(isGrantActive({ expiresAt, revokedAt: null }, now), true);
  assert.equal(isGrantActive({ expiresAt, revokedAt: null }, new Date("2026-11-05T10:59:59Z")), true);
  assert.equal(isGrantActive({ expiresAt, revokedAt: null }, new Date("2026-11-05T11:00:00Z")), false);
  assert.equal(isGrantActive({ expiresAt, revokedAt: new Date("2026-11-05T10:10:00Z") }, now), false);
  assert.equal(isGrantActive(null, now), false);
});
