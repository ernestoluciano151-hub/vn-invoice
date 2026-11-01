import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_ITEM_FORM,
  itemFromForm,
  itemPvp,
  itemTaxOptions,
  validateItemForm,
} from "../../src/modules/products/domain/item-form.ts";
import { AGT_EXEMPTION_REASONS, findExemptionReason } from "../../src/modules/fiscal-engine/catalog/agt-exemption-reasons.ts";

const D = "2026-11-01";
const none = new Set<string>();

test("opções de IVA no cadastro: Isento e 14% (decisão do responsável)", () => {
  assert.deepEqual(itemTaxOptions(D).map((r) => r.id), ["IVA-ISENTO", "IVA-RATE-01"]);
});

test("PVP com IVA 14%: 6 000 → 6 840 (exemplo do FactPlus)", () => {
  assert.equal(itemPvp({ unitPrice: "6000", taxRuleId: "IVA-RATE-01" }, D), "6840.00");
  assert.equal(itemPvp({ unitPrice: "1.416.775,00", taxRuleId: "IVA-ISENTO" }, D), "1416775.00");
  // imposto por excesso ao cêntimo (regra AGT): 33,33 × 14% = 4,6662 → 4,67
  assert.equal(itemPvp({ unitPrice: "33,33", taxRuleId: "IVA-RATE-01" }, D), "38.00");
  assert.equal(itemPvp({ unitPrice: "abc", taxRuleId: "IVA-RATE-01" }, D), null);
});

test("isento exige motivo; o motivo tem de existir na tabela oficial", () => {
  const base = { ...EMPTY_ITEM_FORM, code: "X1", description: "Serviço", unitPrice: "100" };
  assert.ok(validateItemForm({ ...base, taxRuleId: "IVA-ISENTO" }, D, none).exemptionCode);
  assert.ok(validateItemForm({ ...base, taxRuleId: "IVA-ISENTO", exemptionCode: "M99" }, D, none).exemptionCode);
  assert.deepEqual(validateItemForm({ ...base, taxRuleId: "IVA-ISENTO", exemptionCode: "M00" }, D, none), {});
});

test("com IVA 14% não se aceita motivo de isenção", () => {
  const base = { ...EMPTY_ITEM_FORM, code: "X1", description: "Serviço", unitPrice: "100", taxRuleId: "IVA-RATE-01" };
  assert.deepEqual(validateItemForm(base, D, none), {});
  assert.ok(validateItemForm({ ...base, exemptionCode: "M13" }, D, none).exemptionCode);
});

test("campos obrigatórios e código único", () => {
  const e = validateItemForm({ ...EMPTY_ITEM_FORM, exemptionCode: "M00" }, D, none);
  assert.ok(e.code && e.description && e.unitPrice);
  const dup = validateItemForm({ ...EMPTY_ITEM_FORM, code: "abc", description: "x", unitPrice: "1", exemptionCode: "M00" }, D, new Set(["abc"]));
  assert.ok(dup.code);
});

test("item gravado: motivo só fica se a regra for de isenção", () => {
  const f = { ...EMPTY_ITEM_FORM, code: " A1 ", description: " Kit ", unitPrice: "6.000,00", taxRuleId: "IVA-RATE-01", exemptionCode: "M13" };
  const it = itemFromForm(f, "id1", "2026-11-01T00:00:00Z");
  assert.equal(it.code, "A1");
  assert.equal(it.unitPrice, "6000");
  assert.equal(it.exemptionCode, null);
});

test("tabela oficial AGT: 38 códigos únicos, menção não vazia, avisos em M10/M15/M16", () => {
  assert.equal(AGT_EXEMPTION_REASONS.length, 38);
  assert.equal(new Set(AGT_EXEMPTION_REASONS.map((r) => r.code)).size, 38);
  assert.ok(AGT_EXEMPTION_REASONS.every((r) => r.mention.length > 5));
  assert.equal(findExemptionReason("M13")?.mention, "Isento nos termos da alínea d) do nº1 do artigo 12.º do CIVA");
  assert.ok(findExemptionReason("M10")?.warning && findExemptionReason("M16")?.warning);
});
