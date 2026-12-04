// Taxas usadas aqui são FICTÍCIAS e servem só para testar a aritmética.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateDocument, calculateLine } from "../../src/modules/invoicing/domain/calculate.ts";
import { Money, formatDecimal, formatDecimalInput, formatMoney, formatQuantity, parseDecimalInput, roundUp2 } from "../../src/modules/invoicing/domain/money.ts";
import { integerInWords, kwanzaAmountInWords } from "../../src/modules/invoicing/domain/amount-in-words.ts";
import type { TaxRate } from "../../src/modules/invoicing/config/tax-rates.ts";
import { NO_TAX } from "../../src/modules/invoicing/config/tax-rates.ts";

const TEST_RATE: TaxRate = { id: "t10", label: "Taxa de teste 10%", ratePercent: "10", kind: "standard", confirmed: true };
const line = (quantity: string, unitPrice: string, discountPercent = "0", taxRateId = "t10") => ({
  quantity,
  unitPrice,
  discountPercent,
  taxRateId,
});

test("parse: formatos pt e técnico", () => {
  assert.equal(parseDecimalInput("1 234,50"), "1234.5");
  assert.equal(parseDecimalInput("1.234,50"), "1234.5");
  assert.equal(parseDecimalInput("1234.50"), "1234.5");
  assert.equal(parseDecimalInput("1.234.567"), "1234567");
  assert.equal(parseDecimalInput("abc"), null);
  assert.equal(parseDecimalInput("1,2,3"), null);
  assert.equal(parseDecimalInput(""), null);
  // Formatos ambíguos/ingleses são rejeitados, não lidos 1000× errados.
  assert.equal(parseDecimalInput("1,234.50"), null);
  assert.equal(parseDecimalInput("1,5.5"), null);
  assert.equal(parseDecimalInput("12.3,4"), null);
  assert.equal(parseDecimalInput("12.34.56"), null);
  assert.equal(parseDecimalInput("1.5"), "1.5");
  assert.equal(parseDecimalInput("-2,5"), "-2.5");
});

test("formatação AOA determinística: ponto nos milhares, vírgula nas casas (decisão de 03/12/2026)", () => {
  assert.equal(formatDecimal("1234567.891"), "1.234.567,89");
  assert.equal(formatMoney("300000"), "300.000,00 Kz");
  assert.equal(formatMoney("999.995"), "1.000,00 Kz");
  assert.equal(formatMoney("999"), "999,00 Kz");
  assert.equal(formatMoney("0"), "0,00 Kz");
  assert.equal(formatMoney("0.5"), "0,50 Kz");
  assert.equal(formatMoney("-15.5"), "-15,50 Kz");
  assert.equal(formatMoney("-1234567.8"), "-1.234.567,80 Kz");
  assert.equal(formatQuantity("1234"), "1.234");
  assert.equal(formatQuantity("1.5"), "1,5");
});

test("o que se mostra volta a ler-se com o mesmo valor; num campo editável não há milhares", () => {
  for (const v of ["0", "0.01", "999.99", "1000", "1234567.89", "-2500.5"]) {
    assert.equal(parseDecimalInput(formatDecimal(v)), new Money(v).toString());
  }
  assert.equal(formatDecimalInput("1234"), "1234");
  assert.equal(formatDecimalInput("1234.50"), "1234,5");
  assert.equal(formatDecimalInput("0.000001"), "0,000001");
  for (const v of ["1234", "1234.5", "0.25", "1000000"]) assert.equal(parseDecimalInput(formatDecimalInput(v)), new Money(v).toString());
});

test("imposto por linha arredonda por excesso (AGT-DOC-06)", () => {
  assert.equal(roundUp2("23.144").toFixed(2), "23.15");
  assert.equal(roundUp2("0.001844").toFixed(2), "0.01");
  assert.equal(roundUp2("5.9999999").toFixed(2), "6.00");
  // 33,33 × 10% = 3,333 → 3,34
  assert.equal(calculateLine(line("1", "33.33"), TEST_RATE).tax, "3.34");
});

test("linha: bruto, desconto, base e total", () => {
  const r = calculateLine(line("3", "33.333", "10"), TEST_RATE);
  assert.deepEqual(r, { gross: "100.00", discount: "10.00", base: "90.00", tax: "9.00", total: "99.00" });
});

test("documento: soma das linhas arredondadas fecha ao cêntimo", () => {
  const t = calculateDocument([line("1", "0.333"), line("1", "0.333"), line("1", "0.333")], [TEST_RATE]);
  assert.equal(t.subtotal, "0.99");
  assert.equal(t.taxTotal, "0.12"); // 3 × 0,04 (0,33 × 10% = 0,033 → 0,04 por excesso)
  assert.equal(t.total, "1.11");
  assert.equal(t.taxes.length, 1);
  assert.equal(t.taxes[0].base, "0.99");
});

test("documento: quantidades fraccionárias, desconto de 100% e sem imposto", () => {
  const t = calculateDocument([line("1.5", "1000", "0", NO_TAX.id), line("2", "500", "100", NO_TAX.id)], [NO_TAX]);
  assert.equal(t.subtotal, "2500.00");
  assert.equal(t.discountTotal, "1000.00");
  assert.equal(t.netTotal, "1500.00");
  assert.equal(t.taxTotal, "0.00");
  assert.equal(t.total, "1500.00");
  assert.equal(t.taxes.length, 0); // "sem imposto" não aparece no quadro de impostos
});

test("documento: sem ponto flutuante (0,1 + 0,2)", () => {
  const t = calculateDocument([line("1", "0.1", "0", NO_TAX.id), line("1", "0.2", "0", NO_TAX.id)], [NO_TAX]);
  assert.equal(t.total, "0.30");
});

test("por extenso", () => {
  assert.equal(integerInWords(0), "zero");
  assert.equal(integerInWords(100), "cem");
  assert.equal(integerInWords(101), "cento e um");
  assert.equal(integerInWords(1200), "mil e duzentos");
  assert.equal(integerInWords(1234), "mil duzentos e trinta e quatro");
  assert.equal(integerInWords(2_500_000), "dois milhões e quinhentos mil");
  assert.equal(kwanzaAmountInWords("1"), "Um kwanza");
  assert.equal(kwanzaAmountInWords("1000000"), "Um milhão de kwanzas");
  assert.equal(kwanzaAmountInWords("1234.50"), "Mil duzentos e trinta e quatro kwanzas e cinquenta cêntimos");
  assert.equal(kwanzaAmountInWords("0.01"), "Um cêntimo");
  assert.equal(kwanzaAmountInWords("0"), "Zero kwanzas");
  assert.equal(kwanzaAmountInWords("300000"), "Trezentos mil kwanzas");
  assert.equal(kwanzaAmountInWords("2000000"), "Dois milhões de kwanzas");
  assert.equal(kwanzaAmountInWords("0.50"), "Cinquenta cêntimos");
  assert.equal(kwanzaAmountInWords("1001.10"), "Mil e um kwanzas e dez cêntimos");
  assert.equal(kwanzaAmountInWords("1000000.01"), "Um milhão de kwanzas e um cêntimo");
});

test("por extenso: escala longa (mil milhões, bilião)", () => {
  assert.equal(integerInWords(1000), "mil");
  assert.equal(integerInWords(1001), "mil e um");
  assert.equal(integerInWords(1100), "mil e cem");
  assert.equal(integerInWords(21), "vinte e um");
  assert.equal(integerInWords(101_000), "cento e um mil");
  assert.equal(integerInWords(1_000_001), "um milhão e um");
  assert.equal(integerInWords(1_200_000), "um milhão e duzentos mil");
  assert.equal(integerInWords(1_000_000_000), "mil milhões");
  assert.equal(integerInWords(1_001_000_000), "mil e um milhões");
  assert.equal(integerInWords(2_100_000_000), "dois mil e cem milhões");
  assert.equal(integerInWords(999_999_999), "novecentos e noventa e nove milhões novecentos e noventa e nove mil novecentos e noventa e nove");
  assert.equal(integerInWords(1_000_000_000_000), "um bilião");
  assert.equal(kwanzaAmountInWords("1000000000"), "Mil milhões de kwanzas");
  assert.equal(kwanzaAmountInWords("2000000000000"), "Dois biliões de kwanzas");
});

test("por extenso: nunca lança erro em valores enormes (devolve null)", () => {
  assert.equal(kwanzaAmountInWords("1000000000000000"), null);
});
