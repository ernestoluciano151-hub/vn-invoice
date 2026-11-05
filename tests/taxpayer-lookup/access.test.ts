// Consulta de NIF: quem pode e quantas vezes por empresa (src/modules/taxpayer-lookup/domain/access.ts).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { can, TENANT_ROLES } from "../../src/modules/authorization/domain/permissions.ts";
import { canLookupTaxpayer, PerKeyRateLimit, TENANT_LOOKUPS_PER_MINUTE } from "../../src/modules/taxpayer-lookup/domain/access.ts";

describe("consulta de NIF: acesso", () => {
  test("só quem preenche fichas de clientes ou da empresa consulta; o contabilista, só de leitura, não", () => {
    const allowed = Object.fromEntries(TENANT_ROLES.map((role) => [role, canLookupTaxpayer((r, a) => can(role, r, a))]));
    assert.deepEqual(allowed, { owner: true, admin: true, operator: true, accountant: false });
  });
});

describe("consulta de NIF: limite por empresa", () => {
  test("na fronteira: o máximo passa, o seguinte não, e a janela volta a abrir passado um minuto", () => {
    let now = 1_000_000;
    const limit = new PerKeyRateLimit(TENANT_LOOKUPS_PER_MINUTE, 60_000, () => now);
    for (let i = 0; i < TENANT_LOOKUPS_PER_MINUTE; i++) assert.equal(limit.take("empresa-a"), true, `consulta ${i + 1}`);
    assert.equal(limit.take("empresa-a"), false);
    now += 59_999;
    assert.equal(limit.take("empresa-a"), false, "a janela ainda não passou");
    now += 1;
    assert.equal(limit.take("empresa-a"), true, "passado um minuto da primeira, volta a haver lugar");
  });

  test("uma empresa no limite não gasta a vez das outras", () => {
    const limit = new PerKeyRateLimit(2, 60_000, () => 0);
    assert.equal(limit.take("a"), true);
    assert.equal(limit.take("a"), true);
    assert.equal(limit.take("a"), false);
    assert.equal(limit.take("b"), true);
  });

  test("um pedido recusado não conta, por isso insistir não atrasa a reabertura", () => {
    let now = 0;
    const limit = new PerKeyRateLimit(1, 1_000, () => now);
    assert.equal(limit.take("a"), true);
    for (let i = 0; i < 5; i++) {
      now += 100;
      assert.equal(limit.take("a"), false);
    }
    now = 1_000;
    assert.equal(limit.take("a"), true);
  });
});
