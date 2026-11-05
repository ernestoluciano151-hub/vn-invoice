// Histórico do perfil fiscal (decisões de 04/11/2026, §5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeFiscalChange, fiscalChanges, isFiscalChangeList } from "../../src/modules/company/domain/fiscal-changes.ts";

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

test("o histórico só aceita listas com a forma gravada", () => {
  assert.equal(isFiscalChangeList([{ field: "vatRegime", from: "general", to: "simplified" }]), true);
  assert.equal(isFiscalChangeList([]), false);
  assert.equal(isFiscalChangeList([{ field: "address", from: "a", to: "b" }]), false);
  assert.equal(isFiscalChangeList([{ field: "name", from: 1, to: "b" }]), false);
  assert.equal(isFiscalChangeList({ field: "name", from: "a", to: "b" }), false);
});

test("o histórico mostra o regime e a taxa pelos nomes do ecrã, e o vazio como sem valor", () => {
  const labels = (id: string) => (id === "IVA-RATE-01" ? "IVA 14%" : undefined);
  assert.deepEqual(describeFiscalChange({ field: "vatRegime", from: "general", to: "simplified" }, labels), {
    field: "vatRegime",
    label: "Regime de IVA",
    from: "Regime Geral",
    to: "Regime Simplificado",
  });
  assert.deepEqual(describeFiscalChange({ field: "defaultTaxRuleId", from: "", to: "IVA-RATE-01" }, labels), {
    field: "defaultTaxRuleId",
    label: "Taxa sugerida nos itens novos",
    from: null,
    to: "IVA 14%",
  });
  // Um valor que já não se reconhece aparece como foi guardado.
  assert.equal(describeFiscalChange({ field: "defaultTaxRuleId", from: "REGRA-ANTIGA", to: "" }, labels).from, "REGRA-ANTIGA");
  assert.equal(describeFiscalChange({ field: "taxId", from: "5000000000", to: "5000000001" }, labels).to, "5000000001");
});
