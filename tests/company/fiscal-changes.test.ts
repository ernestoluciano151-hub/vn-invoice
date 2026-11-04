// Histórico do perfil fiscal (decisões de 04/11/2026, §5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fiscalChanges } from "../../src/modules/company/domain/fiscal-changes.ts";

test("só os campos fiscais que mudaram entram, com o valor anterior e o novo", () => {
  const before = { taxId: "5000000000", name: "Loja", vatRegime: "simplified" as const, defaultTaxRuleId: "IVA-14", address: "Rua 1" };
  const after = { ...before, vatRegime: "general" as const, address: "Rua 2" };
  assert.deepEqual(fiscalChanges(before, after), [{ field: "vatRegime", from: "simplified", to: "general" }]);
});

test("sem perfil anterior, tudo o que tem valor conta como novo; espaços à volta não contam", () => {
  assert.deepEqual(fiscalChanges(null, { taxId: "5000000000", name: " Loja ", vatRegime: "", defaultTaxRuleId: "" }), [
    { field: "taxId", from: "", to: "5000000000" },
    { field: "name", from: "", to: "Loja" },
  ]);
  assert.deepEqual(fiscalChanges({ name: "Loja" }, { name: "Loja " }), []);
});
