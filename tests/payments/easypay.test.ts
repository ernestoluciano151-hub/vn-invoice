// Testes da preparação EasyPay: configuração, widget, protecção da rota e decisão de activação.
// Todas as chaves são fictícias. Nenhum teste contacta a EasyPay.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EASYPAY_API_HOSTS,
  EasyPayConfigError,
  easyPayStatus,
  isEasyPayAvailable,
  loadEasyPayConfig,
  redactEasyPayConfig,
} from "../../src/modules/payments/easypay/config.ts";
import { buildWidgetConfig, widgetCspOrigins } from "../../src/modules/payments/easypay/widget.ts";
import { toProviderChargeState } from "../../src/modules/payments/easypay/charge-status.ts";
import {
  isValidMerchantTransactionId,
  newMerchantTransactionId,
} from "../../src/modules/payments/domain/merchant-transaction-id.ts";
import { verifyProviderCharge, type ExpectedPayment } from "../../src/modules/payments/domain/verify-charge.ts";
import type { ProviderCharge } from "../../src/modules/payments/domain/provider.ts";
import { checkWidgetConfigRequest } from "../../src/modules/payments/http/widget-config-guard.ts";

const FULL_TEST_ENV = {
  EASYPAY_ENVIRONMENT: "test",
  EASYPAY_TOKEN_URL: "https://login.example.test/oauth2/token",
  EASYPAY_TOKEN_RESOURCE: "resource-fake",
  EASYPAY_CLIENT_ID: "client-fake",
  EASYPAY_CLIENT_SECRET: "secret-fake",
  EASYPAY_REF_METHOD: "REF_FAKE01",
  EASYPAY_MERCHANT_NAME: "Empresa Teste",
  EASYPAY_WIDGET_API_KEY: "widget-key-fake",
  EASYPAY_WIDGET_CLIENT_ID: "widget-client-fake",
};

// ---------- Configuração ----------

test("sem variáveis, a EasyPay fica desligada e indisponível", () => {
  const config = loadEasyPayConfig({});
  assert.equal(config.environment, "disabled");
  assert.equal(config.apiBaseUrl, null);
  assert.equal(isEasyPayAvailable(config), false);
});

test("ambiente de teste com tudo preenchido usa o host de teste com a versão v2.0", () => {
  const config = loadEasyPayConfig(FULL_TEST_ENV);
  assert.equal(config.apiBaseUrl, `${EASYPAY_API_HOSTS.test}/v2.0`);
  assert.deepEqual(config.missing, []);
  assert.equal(isEasyPayAvailable(config), true);
});

test("variáveis em falta deixam os pagamentos indisponíveis e são listadas pelo nome", () => {
  const config = loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_CLIENT_SECRET: "", EASYPAY_WIDGET_API_KEY: "  " });
  assert.equal(isEasyPayAvailable(config), false);
  assert.deepEqual(config.missing, ["EASYPAY_CLIENT_SECRET", "EASYPAY_WIDGET_API_KEY"]);
});

test("produção é recusada fora de NODE_ENV=production ou sem autorização explícita", () => {
  const env = { ...FULL_TEST_ENV, EASYPAY_ENVIRONMENT: "production" };
  assert.throws(() => loadEasyPayConfig(env), EasyPayConfigError);
  assert.throws(() => loadEasyPayConfig({ ...env, NODE_ENV: "production" }), EasyPayConfigError);
  assert.throws(() => loadEasyPayConfig({ ...env, EASYPAY_ALLOW_PRODUCTION: "true", NODE_ENV: "development" }), EasyPayConfigError);
  const prod = loadEasyPayConfig({ ...env, EASYPAY_ALLOW_PRODUCTION: "true", NODE_ENV: "production" });
  assert.equal(prod.apiBaseUrl, `${EASYPAY_API_HOSTS.production}/v2.0`);
});

test("o ambiente de teste não pode apontar para o servidor de produção", () => {
  assert.throws(
    () => loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_API_URL: EASYPAY_API_HOSTS.production }),
    /só pode ser usado com EASYPAY_ENVIRONMENT=production/,
  );
});

test("endereços sem HTTPS, ambiente desconhecido e método REF mal formado são recusados", () => {
  assert.throws(() => loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_TOKEN_URL: "http://login.example.test" }), /HTTPS/);
  assert.throws(() => loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_WIDGET_REDIRECT_URI: "nao-e-url" }), /endereço válido/);
  assert.throws(() => loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_WIDGET_CSP_EXTRA: "http://cdn.example.test" }), /HTTPS/);
  assert.throws(() => loadEasyPayConfig({ EASYPAY_ENVIRONMENT: "sandbox" }), /inválido/);
  assert.throws(() => loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_REF_METHOD: "GPO_X" }), /REF_<chave>/);
});

test("o estado e a versão para logs nunca contêm segredos", () => {
  const config = loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_WEBHOOK_SECRET: "hook-fake" });
  const serialized = JSON.stringify([redactEasyPayConfig(config), easyPayStatus(config)]);
  for (const secret of ["secret-fake", "client-fake", "widget-key-fake", "widget-client-fake", "hook-fake"]) {
    assert.equal(serialized.includes(secret), false, secret);
  }
  assert.equal(easyPayStatus(config).webhookSecretConfigured, true);
});

// ---------- Widget ----------

test("o widget usa modo async, valor e identificador do servidor", () => {
  const config = loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_WIDGET_REDIRECT_URI: "https://app.example.test/retorno" });
  const widget = buildWidgetConfig(config, { merchantTransactionId: "VN123ABC", amount: "20000", description: "ESSENCIAL trimestral" });
  assert.equal(widget.scriptUrl, "https://widget.appypay.co.ao/main.js");
  assert.equal(widget.attributes["data-request-type"], "async");
  assert.equal(widget.attributes["data-payment-amount"], "20000.00");
  assert.equal(widget.attributes["data-merchant-tx-id"], "VN123ABC");
  assert.equal(widget.attributes["data-redirect-uri"], "https://app.example.test/retorno");
  assert.equal(JSON.stringify(widget).includes("secret-fake"), false, "o segredo da API nunca vai para o widget");
});

test("o widget não é construído com a EasyPay indisponível ou com dados inválidos", () => {
  const config = loadEasyPayConfig(FULL_TEST_ENV);
  assert.throws(() => buildWidgetConfig(loadEasyPayConfig({}), { merchantTransactionId: "VN1", amount: "1", description: "x" }), /indisponíveis/);
  assert.throws(() => buildWidgetConfig(config, { merchantTransactionId: "VN-1", amount: "1", description: "x" }), /merchantTransactionId/);
  assert.throws(() => buildWidgetConfig(config, { merchantTransactionId: "VN1", amount: "0", description: "x" }), /positivo/);
});

test("a CSP autoriza o script oficial e só as origens extra configuradas", () => {
  const config = loadEasyPayConfig({ ...FULL_TEST_ENV, EASYPAY_WIDGET_CSP_EXTRA: "https://a.example.test https://a.example.test/x" });
  assert.deepEqual(widgetCspOrigins(config), ["https://widget.appypay.co.ao", "https://a.example.test"]);
});

// ---------- Identificador e estados ----------

test("merchantTransactionId gerado tem até 15 letras e números", () => {
  for (let i = 0; i < 200; i += 1) {
    const id = newMerchantTransactionId();
    assert.equal(id.length, 15);
    assert.ok(isValidMerchantTransactionId(id), id);
  }
  assert.equal(isValidMerchantTransactionId("A".repeat(16)), false);
  assert.equal(isValidMerchantTransactionId(""), false);
});

test("estados da AppyPay são traduzidos e um estado desconhecido não vira pago", () => {
  assert.equal(toProviderChargeState("Requested"), "pending");
  assert.equal(toProviderChargeState("Pending"), "pending");
  assert.equal(toProviderChargeState("Success"), "paid");
  assert.equal(toProviderChargeState("Failed"), "failed");
  assert.equal(toProviderChargeState("Expired"), "expired");
  assert.equal(toProviderChargeState("expired"), "unknown");
  assert.equal(toProviderChargeState("success"), "unknown");
  assert.equal(toProviderChargeState(undefined), "unknown");
});

// ---------- Activação ----------

const expected: ExpectedPayment = { merchantTransactionId: "VNABC123", amount: "24000.00", currency: "AOA" };
const charge = (over: Partial<ProviderCharge> = {}): ProviderCharge => ({
  providerChargeId: "charge-1",
  merchantTransactionId: "VNABC123",
  amount: "24000",
  currency: "AOA",
  state: "paid",
  reference: null,
  feeAmount: null,
  ...over,
});

test("só activa com pagamento concluído, mesmo identificador, mesma moeda e mesmo valor", () => {
  assert.deepEqual(verifyProviderCharge(expected, charge()), { outcome: "activate" });
});

test("valor alterado no widget, identificador trocado ou cobrança inexistente viram discrepância", () => {
  assert.deepEqual(verifyProviderCharge(expected, charge({ amount: "2400" })), { outcome: "discrepancy", reason: "amount_mismatch" });
  assert.deepEqual(verifyProviderCharge(expected, charge({ amount: "abc" })), { outcome: "discrepancy", reason: "amount_mismatch" });
  assert.deepEqual(verifyProviderCharge(expected, charge({ merchantTransactionId: "VNOTHER" })), { outcome: "discrepancy", reason: "transaction_mismatch" });
  assert.deepEqual(verifyProviderCharge(expected, charge({ currency: "USD" })), { outcome: "discrepancy", reason: "currency_mismatch" });
  assert.deepEqual(verifyProviderCharge(expected, charge({ state: "unknown" })), { outcome: "discrepancy", reason: "unknown_state" });
  assert.deepEqual(verifyProviderCharge(expected, null), { outcome: "discrepancy", reason: "charge_not_found" });
});

test("pendente e falhado não activam", () => {
  assert.deepEqual(verifyProviderCharge(expected, charge({ state: "pending" })), { outcome: "pending" });
  assert.deepEqual(verifyProviderCharge(expected, charge({ state: "failed" })), { outcome: "failed" });
  assert.deepEqual(verifyProviderCharge(expected, charge({ state: "expired" })), { outcome: "expired" });
});

// ---------- Protecção da rota ----------

const request = (headers: Record<string, string>, method = "POST") => ({
  method,
  url: "https://vninvoice.co.ao/api/payments/easypay/widget-config",
  headers: new Headers(headers),
});
const session = { userId: "u1", tenantId: "t1" };
const sameSite = { "sec-fetch-site": "same-origin", origin: "https://vninvoice.co.ao", "content-type": "application/json" };

test("a rota do widget exige sessão", () => {
  assert.deepEqual(checkWidgetConfigRequest(request(sameSite), null), { ok: false, status: 401, error: "unauthenticated" });
  assert.deepEqual(checkWidgetConfigRequest(request(sameSite), session), { ok: true });
});

test("a rota do widget recusa outros sites, outros métodos e corpos que não são JSON", () => {
  assert.equal(checkWidgetConfigRequest(request({ ...sameSite, "sec-fetch-site": "cross-site" }), session).ok, false);
  assert.equal(checkWidgetConfigRequest(request({ ...sameSite, origin: "https://atacante.example" }), session).ok, false);
  assert.deepEqual(checkWidgetConfigRequest(request(sameSite, "GET"), session), { ok: false, status: 405, error: "method_not_allowed" });
  assert.deepEqual(
    checkWidgetConfigRequest(request({ ...sameSite, "content-type": "text/plain" }), session),
    { ok: false, status: 415, error: "unsupported_media_type" },
  );
});
