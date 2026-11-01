// Dados FICTÍCIOS com a forma da exportação do FactPlus — nunca dados reais nos testes.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mapPaymentMethod,
  mapPaymentTerm,
  normalizeCompany,
  normalizeCustomer,
  normalizeFactplusExport,
  normalizeItem,
  parseFactplusMoney,
} from "../../src/modules/import/factplus.ts";

test("dinheiro: formato FactPlus → decimal canónico", () => {
  assert.equal(parseFactplusMoney("1.416.775,00 Kz"), "1416775");
  assert.equal(parseFactplusMoney("19.850,50 Kz"), "19850.5");
  assert.equal(parseFactplusMoney("0,00 Kz"), "0");
  assert.equal(parseFactplusMoney(""), null);
  assert.equal(parseFactplusMoney("abc"), null);
});

test("prazos e meios de pagamento", () => {
  assert.equal(mapPaymentTerm("90 dias"), "net90");
  assert.equal(mapPaymentTerm("Pronto pagamento"), "immediate");
  assert.equal(mapPaymentTerm("Outro"), undefined);
  assert.equal(mapPaymentMethod("Transferência bancária ou débito direto autorizado"), "bank_transfer");
  assert.equal(mapPaymentMethod("Cartão de débito"), "card_tpa");
  assert.equal(mapPaymentMethod("Numerário"), "cash");
  assert.equal(mapPaymentMethod("Letra comercial"), "other");
});

const rawCustomer = {
  id: "100",
  name: "Cliente Teste, Lda",
  taxId: "000000000",
  details: { Nome: "Cliente Teste, Lda", Contribuinte: "000000000", Endereço: "Rua Teste", Cidade: "Huíla", País: "Angola", Email: "-", Telefone: "-" },
  contact: { Nome: "Pessoa Teste", Email: "", Telefone: "", Telemóvel: "900000000" },
  prefs: { "Nº de cópias": "em Duplicado", Vencimento: "30 dias", "Meio de pagamento": "Numerário", Observações: "Nota teste" },
};

test("cliente: província, contacto e preferências", () => {
  const c = normalizeCustomer(rawCustomer)!;
  assert.equal(c.id, "fp-100");
  assert.equal(c.province, "Huíla");
  assert.equal(c.email, "");
  assert.equal(c.contactPhone, "900000000");
  assert.deepEqual(c.billing, { paymentTermId: "net30", paymentMethodId: "cash", notes: "Nota teste", copies: "duplicate" });
  assert.equal(normalizeCustomer({ details: {} }), null);
});

test("cliente estrangeiro: cidade fica no município", () => {
  const c = normalizeCustomer({ ...rawCustomer, details: { ...rawCustomer.details, Cidade: "Lisboa", País: "Portugal" } })!;
  assert.equal(c.municipality, "Lisboa");
  assert.equal(c.province, "");
});

test("item: preço, unidade e notas fiscais só informativas", () => {
  const i = normalizeItem({ id: "7", code: "T1", description: "Serviço teste", unitPrice: "15.000,00 Kz", tax: "0.00 %", unit: "Serviço", exemptionReason: "Motivo teste" })!;
  assert.equal(i.unitPrice, "15000");
  assert.equal(i.type, "service");
  assert.equal(i.importedExemptionNote, "Motivo teste");
  assert.equal(i.source, "factplus-import");
  assert.equal(normalizeItem({ code: "X", description: "Y", unitPrice: "abc" }), null);
});

test("empresa: dados bancários", () => {
  const co = normalizeCompany({
    account: { name: "Empresa Teste", fid: "000", city: "LUANDA" },
    personalization: { observations: "Obs", bankdata1: "Outro", bankdata_1: "Nº de Conta", bankdata__1: "111", bankdata2: "NIB", bankdata__2: "", bankdata3: "IBAN", bankdata__3: "AO06" },
  })!;
  assert.deepEqual(co.bankAccounts, [
    { label: "Nº de Conta", value: "111" },
    { label: "IBAN", value: "AO06" },
  ]);
});

test("exportação completa: ordena e conta ignorados", () => {
  const n = normalizeFactplusExport({
    exportedAt: "2026-10-29T00:00:00Z",
    customers: [rawCustomer, { details: {} }],
    items: [{ code: "B", description: "Beta", unitPrice: "1,00 Kz" }, { code: "A", description: "Alfa", unitPrice: "2,00 Kz" }],
  });
  assert.equal(n.customers.length, 1);
  assert.equal(n.skipped.customers, 1);
  assert.deepEqual(n.catalog.map((i) => i.name), ["Alfa", "Beta"]);
});
