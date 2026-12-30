// Avarias do fornecedor de pagamentos (docs/infra/plano-alerta-pagamentos.md): regras puras, sem rede nem base.
import { test } from "node:test";
import assert from "node:assert/strict";
import { platformAlertEmail } from "../../src/modules/communications/email/templates.ts";
import {
  alertMessage,
  closesQuietly,
  dueAlert,
  failureLabel,
  incidentKind,
  luandaMoment,
  probeDue,
  ProviderFailureError,
  providerFailure,
  recoveredMessage,
} from "../../src/modules/payments/domain/incident.ts";
import { ACCESS_CHECK_ID, createEasyPayProvider, EasyPayApiError, type FetchLike } from "../../src/modules/payments/easypay/client.ts";
import { EASYPAY_TOKEN_TENANTS, loadEasyPayConfig } from "../../src/modules/payments/easypay/config.ts";

const at = (iso: string) => new Date(iso);

test("só os erros do fornecedor contam, com o passo e o código", () => {
  assert.deepEqual(providerFailure(new EasyPayApiError("find_charge", 401)), { step: "find_charge", status: 401 });
  assert.deepEqual(providerFailure(new EasyPayApiError("token", null)), { step: "token", status: null });
  assert.equal(providerFailure(new Error("base em baixo")), null);
  assert.equal(providerFailure("texto"), null);
  assert.equal(incidentKind({ step: "find_charge", status: 401 }), "access");
  assert.equal(incidentKind({ step: "token", status: null }), "access");
  assert.equal(incidentKind({ step: "create_charge", status: 500 }), "reference");
  const missing = providerFailure(new ProviderFailureError("reference_missing", 200, "x"));
  assert.ok(missing);
  assert.equal(incidentKind(missing), "reference");
  assert.equal(failureLabel(missing), "a cobrança foi criada sem referência");
});

test("o teste corre de hora a hora e, depois de uma falha, passados 10 minutos", () => {
  const now = at("2026-12-30T10:00:00Z");
  assert.equal(probeDue(now, null, false), true);
  assert.equal(probeDue(now, at("2026-12-30T09:01:00Z"), false), false);
  assert.equal(probeDue(now, at("2026-12-30T09:00:00Z"), false), true);
  assert.equal(probeDue(now, at("2026-12-30T09:51:00Z"), true), false);
  assert.equal(probeDue(now, at("2026-12-30T09:50:00Z"), true), true);
  assert.equal(probeDue(now, at("2026-12-30T09:50:00.040Z"), true), true, "uns milissegundos a menos não adiam o teste");
});

test("um aviso no início e um por dia, a partir das 8h de Luanda", () => {
  const base = { kind: "access" as const, startedAt: at("2026-12-30T02:00:00Z"), lastFailureAt: at("2026-12-31T06:59:00Z") };
  assert.equal(dueAlert({ ...base, lastAlertAt: null }, at("2026-12-30T02:10:00Z")), "opened", "o primeiro sai a qualquer hora");
  const lastAlertAt = at("2026-12-30T02:10:00Z");
  assert.equal(dueAlert({ ...base, lastAlertAt }, at("2026-12-30T12:00:00Z")), null, "no mesmo dia não repete");
  assert.equal(dueAlert({ ...base, lastAlertAt }, at("2026-12-31T06:59:00Z")), null, "7h59 em Luanda");
  assert.equal(dueAlert({ ...base, lastAlertAt }, at("2026-12-31T07:00:00Z")), "reminder", "8h00 em Luanda");
  // 23h30 UTC já é o dia seguinte em Luanda.
  assert.equal(dueAlert({ ...base, lastAlertAt: at("2026-12-30T23:30:00Z") }, at("2026-12-31T09:00:00Z")), null);
});

test("a avaria da referência só repete o aviso com falhas novas e fecha ao fim de 24 horas sem nenhuma", () => {
  const incident = { kind: "reference" as const, startedAt: at("2026-12-30T10:00:00Z"), lastFailureAt: at("2026-12-30T10:00:00Z"), lastAlertAt: at("2026-12-30T10:00:01Z") };
  assert.equal(dueAlert(incident, at("2026-12-31T08:00:00Z")), null);
  assert.equal(dueAlert({ ...incident, lastFailureAt: at("2026-12-30T18:00:00Z") }, at("2026-12-31T08:00:00Z")), "reminder");
  assert.equal(closesQuietly(incident, at("2026-12-31T09:59:59Z")), false);
  assert.equal(closesQuietly(incident, at("2026-12-31T10:00:00Z")), true);
  assert.equal(closesQuietly({ ...incident, kind: "access" }, at("2027-01-30T10:00:00Z")), false, "o acesso só fecha com prova");
});

test("textos: hora de Luanda, sem travessões, com o erro e sem afirmar o que não se sabe", () => {
  assert.equal(luandaMoment(at("2026-12-24T05:12:00Z"), "desde"), "as 6h12 de 24 de Dezembro");
  assert.equal(luandaMoment(at("2026-12-24T00:05:00Z"), "a"), "à 1h05 de 24 de Dezembro");
  const startedAt = at("2026-12-24T05:12:00Z");
  const opened = alertMessage("opened", { kind: "access", startedAt, failure: { step: "find_charge", status: 401 } });
  assert.equal(opened.subject, "Os pagamentos estão a falhar");
  assert.deepEqual(opened.paragraphs, [
    "A EasyPay está a recusar os nossos pedidos desde as 6h12 de 24 de Dezembro.",
    "Enquanto durar, os clientes não conseguem gerar referências para pagar um plano. Nenhum pagamento é dado como feito por engano.",
    "Erro: consulta de cobranças, HTTP 401.",
  ]);
  const silent = alertMessage("reminder", { kind: "access", startedAt, failure: { step: "token", status: null } });
  assert.equal(silent.subject, "Os pagamentos continuam a falhar");
  assert.match(silent.paragraphs[0], /não está a responder/, "sem resposta não é recusa");
  assert.equal(silent.paragraphs[2], "Erro: pedido de acesso, sem resposta.");
  const back = recoveredMessage({ startedAt }, at("2026-12-30T09:00:00Z"));
  assert.match(back.paragraphs[0], /às 10h00 de 30 de Dezembro\. A falha começou às 6h12 de 24 de Dezembro\./);
  for (const m of [opened, silent, back]) {
    const email = platformAlertEmail({ ...m, url: "https://admin.vninvoice.co.ao/backoffice/pagamentos" });
    assert.ok(!/[—–]/.test(email.subject + email.text + email.html));
    assert.ok(email.text.includes("Ver no backoffice: https://admin.vninvoice.co.ao/backoffice/pagamentos"));
  }
});

test("o teste de acesso só consulta, com um identificador que nunca é nosso, e devolve o passo e o código", async () => {
  const config = loadEasyPayConfig({
    EASYPAY_ENVIRONMENT: "test",
    EASYPAY_TOKEN_URL: `https://login.microsoftonline.com/${EASYPAY_TOKEN_TENANTS.test}/oauth2/token`,
    EASYPAY_TOKEN_RESOURCE: "resource-fake",
    EASYPAY_CLIENT_ID: "client-fake",
    EASYPAY_CLIENT_SECRET: "secret-fake-NAO-PODE-APARECER",
    EASYPAY_REF_METHOD: "REF_FAKE01",
  });
  assert.equal(ACCESS_CHECK_ID.length, 14, "os nossos têm 15");
  let answer = () => Response.json({ payments: [] });
  const calls: { url: string; method: string }[] = [];
  const fetch: FetchLike = async (url, init) => {
    if (url.includes("oauth2")) return Response.json({ access_token: "token-fake", expires_in: "3599" });
    calls.push({ url, method: init?.method ?? "GET" });
    return answer();
  };
  const provider = createEasyPayProvider(config, { fetch });
  await provider.checkAccess();
  answer = () => new Response(null, { status: 404 });
  await provider.checkAccess();
  answer = () => Response.json({ detail: "secret-fake-NAO-PODE-APARECER" }, { status: 401 });
  await assert.rejects(provider.checkAccess(), (error) => {
    assert.deepEqual(providerFailure(error), { step: "find_charge", status: 401 });
    assert.ok(!String(error).includes("NAO-PODE-APARECER"));
    return true;
  });
  assert.ok(calls.every((c) => c.method === "GET" && c.url.includes(`merchantTransactionId=${ACCESS_CHECK_ID}`)));
});
