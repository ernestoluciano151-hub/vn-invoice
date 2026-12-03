// Resumo dos erros dos pagamentos nos registos: passo e código HTTP da API, nunca mensagens com dados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentErrorSummary } from "../../src/modules/payments/domain/error-summary.ts";
import { EasyPayApiError } from "../../src/modules/payments/easypay/client.ts";

test("erro da API: nome, passo e código HTTP", () => {
  assert.equal(paymentErrorSummary(new EasyPayApiError("create_charge", 500)), "EasyPayApiError create_charge HTTP 500");
  assert.equal(paymentErrorSummary(new EasyPayApiError("find_charge", 401)), "EasyPayApiError find_charge HTTP 401");
});

test("erro da API sem resposta (rede ou tempo esgotado)", () => {
  assert.equal(paymentErrorSummary(new EasyPayApiError("token", null)), "EasyPayApiError token sem resposta");
});

test("outros erros: só o nome, nunca a mensagem", () => {
  const error = new Error("Unique constraint failed on email ana@exemplo.ao NIF 5000000000");
  assert.equal(paymentErrorSummary(error), "Error");
  assert.ok(!paymentErrorSummary(error).includes("ana@"));
  assert.equal(paymentErrorSummary(new TypeError("fetch failed")), "TypeError");
});

test("campos estranhos não passam para o registo", () => {
  const odd = Object.assign(new Error("x"), { step: "token; client_secret=abc", status: 500 });
  assert.equal(paymentErrorSummary(odd), "Error");
  const badStatus = Object.assign(new Error("x"), { step: "token", status: "500 segredo" });
  assert.equal(paymentErrorSummary(badStatus), "Error");
});

test("valores que não são erros", () => {
  assert.equal(paymentErrorSummary("texto"), "erro desconhecido");
  assert.equal(paymentErrorSummary(undefined), "erro desconhecido");
});
