// Cliente da API AppyPay, webhook e configuração (Fase 5). Respostas fictícias, com a forma dos exemplos
// oficiais (appypay.stoplight.io, lida a 04/11/2026). Nenhum teste contacta a EasyPay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeDescription, createEasyPayProvider, DESCRIPTION_MAX, EasyPayApiError, toCharge, type FetchLike } from "../../src/modules/payments/easypay/client.ts";
import { EASYPAY_TOKEN_TENANTS, easyPayStatus, isEasyPayApiReady, isEasyPayWidgetReady, loadEasyPayConfig } from "../../src/modules/payments/easypay/config.ts";
import { parseWebhook } from "../../src/modules/payments/easypay/webhook.ts";
import { handleWebhook, type WebhookDeps } from "../../src/modules/payments/http/webhook-handler.ts";

const ENV = {
  EASYPAY_ENVIRONMENT: "test",
  EASYPAY_TOKEN_URL: `https://login.microsoftonline.com/${EASYPAY_TOKEN_TENANTS.test}/oauth2/token`,
  EASYPAY_TOKEN_RESOURCE: "resource-fake",
  EASYPAY_CLIENT_ID: "client-fake",
  EASYPAY_CLIENT_SECRET: "secret-fake-NAO-PODE-APARECER",
  EASYPAY_REF_METHOD: "REF_FAKE01",
};

type Call = { url: string; init?: RequestInit };

function fakeFetch(routes: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return routes({ url, init });
  };
  return { fn, calls };
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const TOKEN = { token_type: "Bearer", expires_in: "3599", access_token: "token-fake" };

/** Exemplo oficial «Sample Webhook — REF». */
const REF_WEBHOOK = {
  id: "56985af8-7256-408c-8e71-99d63dd2074b",
  merchantTransactionId: "030000000301201",
  amount: 100,
  reference: {
    referenceNumber: "300037493",
    dueDate: "2026-06-05T13:32:21",
    entity: "01212",
    nib: "004000000040595510288",
    periodNumber: "8438",
    logNumber: "138439320",
    terminalType: "M",
    terminalTypeDescription: "Multicaixa Express",
    providerPaymentDateTime: "2026-08-18 19:13",
  },
  responseStatus: { successful: true, status: "Success", code: 100, message: "Obrigado!", source: "REF", sourceDetails: { attempt: 1 } },
};

test("configuração: resource obrigatório, API e widget prontos em separado, ambiente de teste sem tokens de produção", () => {
  const api = loadEasyPayConfig(ENV);
  assert.equal(isEasyPayApiReady(api), true);
  assert.equal(isEasyPayWidgetReady(api), false, "sem as chaves do widget só há referências");
  assert.deepEqual(easyPayStatus(api).missing, ["EASYPAY_MERCHANT_NAME", "EASYPAY_WIDGET_API_KEY", "EASYPAY_WIDGET_CLIENT_ID"]);
  assert.equal(isEasyPayApiReady(loadEasyPayConfig({ ...ENV, EASYPAY_TOKEN_RESOURCE: "" })), false);
  assert.throws(
    () => loadEasyPayConfig({ ...ENV, EASYPAY_TOKEN_URL: `https://login.microsoftonline.com/${EASYPAY_TOKEN_TENANTS.production}/oauth2/token` }),
    /tokens de produção/,
  );
});

test("token: client credentials com resource, em cache até perto do fim e partilhado por pedidos ao mesmo tempo", async () => {
  let clock = 1_000_000;
  const { fn, calls } = fakeFetch(({ url }) => (url.includes("/oauth2/token") ? json(TOKEN) : json({ payment: null }, 404)));
  const provider = createEasyPayProvider(loadEasyPayConfig(ENV), { fetch: fn, now: () => clock });
  await Promise.all([provider.getCharge("a1"), provider.getCharge("a2")]);
  const tokenCalls = calls.filter((c) => c.url.includes("/oauth2/token"));
  assert.equal(tokenCalls.length, 1);
  const body = new URLSearchParams(String(tokenCalls[0].init?.body));
  assert.equal(tokenCalls[0].init?.method, "POST");
  assert.equal(body.get("grant_type"), "client_credentials");
  assert.equal(body.get("client_id"), "client-fake");
  assert.equal(body.get("resource"), "resource-fake");
  const apiCall = calls.find((c) => c.url.includes("/charges/a1"))!;
  assert.equal(apiCall.url, "https://gwy-api-tst.appypay.co.ao/v2.0/charges/a1");
  assert.equal(new Headers(apiCall.init?.headers).get("Authorization"), "Bearer token-fake");

  clock += 3599_000 - 30_000; // a menos de 60 s do fim: pede outro
  await provider.getCharge("a3");
  assert.equal(calls.filter((c) => c.url.includes("/oauth2/token")).length, 2);
});

test("erros não citam segredos nem respostas", async () => {
  const { fn } = fakeFetch(() => json({ error: "invalid_credentials", secret: ENV.EASYPAY_CLIENT_SECRET }, 401));
  const provider = createEasyPayProvider(loadEasyPayConfig(ENV), { fetch: fn });
  await assert.rejects(provider.getCharge("a1"), (error: unknown) => {
    assert.ok(error instanceof EasyPayApiError);
    assert.equal(error.step, "token");
    assert.ok(!error.message.includes(ENV.EASYPAY_CLIENT_SECRET));
    return true;
  });
});

test("criar referência: corpo documentado e referência lida da resposta", async () => {
  const { fn, calls } = fakeFetch(({ url }) =>
    url.includes("/oauth2/token")
      ? json(TOKEN)
      : json({
          id: "50625c7f-894b-410b-9ee8-6ef958a534d9",
          responseStatus: { successful: true, status: "Success", code: 101, source: "REF", reference: { referenceNumber: "123456789", dueDate: "2026-11-05T15:00:00", entity: "00123" } },
        }),
  );
  const provider = createEasyPayProvider(loadEasyPayConfig(ENV), { fetch: fn });
  const charge = await provider.createReferenceCharge({ merchantTransactionId: "VNABC123", amount: "24000.00", description: "Subscrição VN INVOICE: Pro, 3 meses" });
  const sent = JSON.parse(String(calls.at(-1)?.init?.body));
  assert.deepEqual(sent, { amount: 24000, currency: "AOA", description: "Subscricao VN INVOICE Pro 3 meses", merchantTransactionId: "VNABC123", paymentMethod: "REF_FAKE01" });
  assert.equal(charge.state, "pending", "uma referência acabada de criar está por pagar, mesmo com status Success");
  assert.deepEqual(charge.reference, { number: "123456789", entity: "00123", dueDate: "2026-11-05T15:00:00" });
  assert.equal(charge.amount, "24000.00");
});

test("consultar: estado traduzido, valor em string, 404 dá null; procurar escolhe a do nosso identificador", async () => {
  const payment = { id: "57af18f2-64b7-4464-a503-3baf741c9f0d", merchantTransactionId: "VNABC123", amount: 24000, currency: "AOA", status: "Success", applicationFeeAmount: 120.5, reference: null };
  const { fn } = fakeFetch(({ url }) => {
    if (url.includes("/oauth2/token")) return json(TOKEN);
    if (url.endsWith("/charges/57af18f2-64b7-4464-a503-3baf741c9f0d")) return json({ payment });
    if (url.includes("/charges?")) return json({ payments: [{ ...payment, id: "x", merchantTransactionId: "VNOUTRO" }, { ...payment, status: "Pending", id: "y" }, payment] });
    return json({}, 404);
  });
  const provider = createEasyPayProvider(loadEasyPayConfig(ENV), { fetch: fn });
  const charge = await provider.getCharge(payment.id);
  assert.equal(charge?.state, "paid");
  assert.equal(charge?.amount, "24000.00");
  assert.equal(charge?.feeAmount, "120.50");
  assert.equal(await provider.getCharge("00000000-0000-0000-0000-000000000000"), null);
  assert.equal(await provider.getCharge("../../etc"), null, "identificador estranho nem chega à API");
  const found = await provider.findChargeByMerchantTransactionId("VNABC123");
  assert.equal(found?.providerChargeId, payment.id, "a paga ganha à pendente; a de outro identificador não conta");
  assert.equal(toCharge({ id: "a", merchantTransactionId: "b", amount: "abc", status: "Success" }), null);
});

test("descrição da cobrança sem caracteres especiais", () => {
  assert.equal(chargeDescription("Subscrição: Pró (3 meses)!"), "Subscricao Pro 3 meses");
  assert.equal(chargeDescription("€€€"), "VN INVOICE");
  // A AppyPay aceita até 50 caracteres (email de 03/12/2026).
  const long = chargeDescription("Subscricao VN INVOICE plano PROFISSIONAL anual com desconto especial");
  assert.ok(long.length <= DESCRIPTION_MAX && DESCRIPTION_MAX === 50, long);
  assert.equal(long, long.trim());
});

test("webhook: lê o exemplo oficial REF e guarda só o resumo, sem NIB", () => {
  const notice = parseWebhook(REF_WEBHOOK);
  assert.ok(notice);
  assert.equal(notice.amount, "100.00");
  assert.equal(notice.status, "Success");
  assert.equal(notice.summary.referenceNumber, "300037493");
  assert.equal(notice.summary.source, "REF");
  assert.ok(!JSON.stringify(notice).includes(REF_WEBHOOK.reference.nib));
  assert.equal(parseWebhook({ ...REF_WEBHOOK, id: "nao-e-uuid" }), null);
  assert.equal(parseWebhook({ ...REF_WEBHOOK, merchantTransactionId: "com-hifen" }), null);
  assert.equal(parseWebhook({ ...REF_WEBHOOK, responseStatus: undefined }), null);
  assert.equal(parseWebhook([REF_WEBHOOK]), null);
});

function webhookRequest(body: string, headers: Record<string, string> = { "content-type": "application/json" }) {
  return new Request("http://localhost/api/webhooks/easypay", { method: "POST", body, headers });
}

function deps(over: Partial<WebhookDeps> = {}) {
  const settled: string[] = [];
  const tasks: (() => Promise<void>)[] = [];
  const d: WebhookDeps = {
    enabled: true,
    record: async () => ({ attemptId: "attempt-1" }),
    settle: async (id) => void settled.push(id),
    afterResponse: (task) => void tasks.push(task),
    ...over,
  };
  return { d, settled, tasks };
}

test("webhook: guarda e responde logo; a reconsulta corre depois da resposta", async () => {
  const { d, settled, tasks } = deps();
  const response = await handleWebhook(webhookRequest(JSON.stringify(REF_WEBHOOK)), d);
  assert.equal(response.status, 200);
  assert.deepEqual(settled, [], "nada decidido antes de responder");
  await Promise.all(tasks.map((t) => t()));
  assert.deepEqual(settled, ["attempt-1"]);
});

test("webhook: identificador que não é nosso fica só registado; recusas claras para o resto", async () => {
  const unknown = deps({ record: async () => ({ attemptId: null }) });
  assert.equal((await handleWebhook(webhookRequest(JSON.stringify(REF_WEBHOOK)), unknown.d)).status, 200);
  assert.equal(unknown.tasks.length, 0);

  assert.equal((await handleWebhook(webhookRequest("{}"), deps({ enabled: false }).d)).status, 503);
  assert.equal((await handleWebhook(webhookRequest("x", { "content-type": "text/plain" }), deps().d)).status, 415);
  assert.equal((await handleWebhook(webhookRequest("{nao json"), deps().d)).status, 400);
  assert.equal((await handleWebhook(webhookRequest(JSON.stringify({ ...REF_WEBHOOK, amount: "muito" })), deps().d)).status, 400);
  assert.equal((await handleWebhook(webhookRequest(JSON.stringify({ ...REF_WEBHOOK, pad: "x".repeat(20_000) })), deps().d)).status, 413);
  const failing = deps({ record: async () => Promise.reject(new Error("base em baixo")) });
  assert.equal((await handleWebhook(webhookRequest(JSON.stringify(REF_WEBHOOK)), failing.d)).status, 500, "sem registo, a EasyPay deve reenviar");
  assert.equal((await handleWebhook(new Request("http://localhost/x", { method: "GET" }), deps().d)).status, 405);
});
