// Brevo, etapa B1 (docs/brevo.md): configuração, decisões da fila, corpos dos pedidos, cliente com um fetch falso,
// implementação desligada sem rede e webhook. Os testes com a base de dados estão em
// tests/integration/marketing-sync.int.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BREVO_API_BASE, createBrevoMarketingContacts } from "../../src/modules/communications/marketing/brevo-client.ts";
import { BREVO_WEBHOOK_HEADER, MarketingConfigError, loadMarketingConfig } from "../../src/modules/communications/marketing/config.ts";
import { MarketingDisabledError, MarketingSyncError, createDisabledMarketingContacts } from "../../src/modules/communications/marketing/contacts.ts";
import { BREVO_ATTRIBUTES, brevoContactBody, brevoEventBody } from "../../src/modules/communications/marketing/domain/brevo-payload.ts";
import {
  afterSyncFailure,
  consentSyncKind,
  contactHash,
  firstNameOf,
  planSync,
  SYNC_MAX_ATTEMPTS,
  type MarketingContact,
} from "../../src/modules/communications/marketing/domain/sync.ts";
import { parseBrevoWebhook } from "../../src/modules/communications/marketing/domain/webhook.ts";
import { handleBrevoWebhook, sameSecret } from "../../src/modules/communications/marketing/webhook-handler.ts";
import { consentEvents } from "../../src/modules/communications/domain/consent.ts";

const SECRET = "s".repeat(48);
const contact = (over: Partial<MarketingContact> = {}): MarketingContact => ({
  email: "ana@exemplo.ao",
  firstName: "Ana",
  companyName: "Loja da Ana",
  plan: "PRO",
  subscriptionStatus: "active",
  ...over,
});

// ---- Configuração ----

test("desligada por omissão: nada é exigido", () => {
  assert.deepEqual(loadMarketingConfig({}), { enabled: false });
  assert.deepEqual(loadMarketingConfig({ BREVO_ENABLED: "false", BREVO_API_KEY: "" }), { enabled: false });
});

test("ligada e incompleta: recusa e diz o nome da variável, nunca o valor", () => {
  assert.throws(
    () => loadMarketingConfig({ BREVO_ENABLED: "true", BREVO_API_KEY: "chave-secreta-de-teste" }),
    (e: Error) => e instanceof MarketingConfigError && /BREVO_LIST_ID/.test(e.message) && /BREVO_WEBHOOK_SECRET/.test(e.message) && !e.message.includes("chave-secreta-de-teste"),
  );
  assert.throws(() => loadMarketingConfig({ BREVO_ENABLED: "true", BREVO_API_KEY: "k", BREVO_LIST_ID: "abc", BREVO_WEBHOOK_SECRET: SECRET }), /BREVO_LIST_ID/);
  assert.throws(() => loadMarketingConfig({ BREVO_ENABLED: "true", BREVO_API_KEY: "k", BREVO_LIST_ID: "0", BREVO_WEBHOOK_SECRET: SECRET }), /BREVO_LIST_ID/);
  assert.throws(() => loadMarketingConfig({ BREVO_ENABLED: "true", BREVO_API_KEY: "k", BREVO_LIST_ID: "7", BREVO_WEBHOOK_SECRET: "curto" }), /BREVO_WEBHOOK_SECRET/);
});

test("ligada e completa", () => {
  assert.deepEqual(loadMarketingConfig({ BREVO_ENABLED: "true", BREVO_API_KEY: " k ", BREVO_LIST_ID: "7", BREVO_WEBHOOK_SECRET: SECRET }), {
    enabled: true,
    apiKey: "k",
    listId: 7,
    webhookSecret: SECRET,
  });
});

// ---- Decisões da fila ----

test("sem consentimento e fora da Brevo: nada sai", () => {
  for (const kind of ["consent_given", "trial_started", "plan_purchased", "subscription_expired", "consent_withdrawn"] as const) {
    assert.deepEqual(planSync({ kind, commercialConsent: false, contact: contact(), synced: { inBrevo: false } }), { action: "none", steps: [] }, kind);
  }
});

test("sem consentimento e ainda na Brevo: o contacto sai, e só isso", () => {
  const plan = planSync({ kind: "plan_purchased", commercialConsent: false, contact: contact(), synced: { inBrevo: true, email: "ana@exemplo.ao", payloadHash: "x" } });
  assert.deepEqual(plan, { action: "remove", steps: [{ op: "remove", email: "ana@exemplo.ao" }] });
});

test("conta eliminada: sai pelo endereço com que ficou na Brevo", () => {
  const plan = planSync({ kind: "account_deleted", commercialConsent: true, contact: null, synced: { inBrevo: true, email: "antigo@exemplo.ao", payloadHash: null } });
  assert.deepEqual(plan.steps, [{ op: "remove", email: "antigo@exemplo.ao" }]);
  assert.deepEqual(planSync({ kind: "account_deleted", commercialConsent: false, contact: null, synced: { inBrevo: false } }).steps, []);
});

test("com consentimento: entra; igual ao que lá está, não sai outra vez; o evento da subscrição sai à mesma", () => {
  const c = contact();
  const first = planSync({ kind: "consent_given", commercialConsent: true, contact: c, synced: { inBrevo: false } });
  assert.equal(first.action, "upsert");
  assert.deepEqual(first.steps.map((s) => s.op), ["upsert"]);
  const same = { inBrevo: true as const, email: c.email, payloadHash: contactHash(c) };
  assert.deepEqual(planSync({ kind: "consent_given", commercialConsent: true, contact: c, synced: same }), { action: "none", steps: [] });
  const event = planSync({ kind: "trial_started", commercialConsent: true, contact: c, synced: same });
  assert.deepEqual(event.steps, [{ op: "event", email: c.email, name: "trial_started" }]);
});

test("email mudado: o contacto antigo sai antes de o novo entrar", () => {
  const plan = planSync({ kind: "consent_given", commercialConsent: true, contact: contact({ email: "Nova@Exemplo.ao" }), synced: { inBrevo: true, email: "ana@exemplo.ao", payloadHash: "x" } });
  assert.deepEqual(plan.steps.map((s) => s.op), ["remove", "upsert"]);
  assert.equal((plan.steps[1] as { contact: MarketingContact }).contact.email, "nova@exemplo.ao");
});

test("só o consentimento comercial entra na fila; um «não» no registo não", () => {
  assert.equal(consentSyncKind({ id: "1", purpose: "commercial", value: true }, "sign_up"), "consent_given");
  assert.equal(consentSyncKind({ id: "1", purpose: "commercial", value: false }, "sign_up"), null);
  assert.equal(consentSyncKind({ id: "1", purpose: "commercial", value: false }, "preferences"), "consent_withdrawn");
  assert.equal(consentSyncKind({ id: "1", purpose: "newsletter", value: true }, "preferences"), null);
});

test("a origem nova brevo_webhook grava só o que mudou, como as preferências", () => {
  const events = consentEvents("brevo_webhook", { commercial: false, newsletter: true }, { commercial: true, newsletter: true });
  assert.deepEqual(events.map((e) => [e.purpose, e.value, e.source]), [["commercial", false, "brevo_webhook"]]);
});

test("novas tentativas: espera crescente e desistência", () => {
  const now = new Date("2026-12-04T10:00:00Z");
  assert.deepEqual(afterSyncFailure(1, now, false), { status: "pending", nextAttemptAt: new Date(now.getTime() + 60_000) });
  assert.deepEqual(afterSyncFailure(1, now, true), { status: "failed" });
  assert.deepEqual(afterSyncFailure(SYNC_MAX_ATTEMPTS, now, false), { status: "failed" });
});

test("primeiro nome: só a primeira palavra", () => {
  assert.equal(firstNameOf("  Ana Maria dos Santos "), "Ana");
  assert.equal(firstNameOf(null), "");
});

// ---- O que vai para a Brevo ----

test("o contacto leva só email, primeiro nome, empresa, plano e estado, nada fiscal", () => {
  const withExtras = { ...contact(), taxId: "5000000000", nif: "5000000000", amount: "12000.00", documents: ["FT 1"] } as MarketingContact;
  const body = brevoContactBody(withExtras, 7);
  assert.deepEqual(Object.keys(body).sort(), ["attributes", "email", "listIds", "updateEnabled"]);
  assert.deepEqual(Object.keys(body.attributes).sort(), Object.values(BREVO_ATTRIBUTES).sort());
  assert.deepEqual(body.listIds, [7]);
  assert.equal(body.updateEnabled, true);
  const json = JSON.stringify(body);
  assert.ok(!json.includes("5000000000") && !json.includes("12000") && !json.includes("FT 1"), json);
  assert.deepEqual(brevoEventBody("Ana@Exemplo.ao", "plan_purchased"), { event_name: "plan_purchased", identifiers: { email_id: "ana@exemplo.ao" } });
});

// ---- Cliente da Brevo com um fetch falso (nada sai da máquina) ----

type Seen = { url: string; method: string; headers: Record<string, string>; body: string | null };
function fakeFetch(statuses: number[]) {
  const seen: Seen[] = [];
  const impl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    seen.push({ url: String(input), method: init?.method ?? "GET", headers: { ...(init?.headers as Record<string, string>) }, body: (init?.body as string) ?? null });
    const status = statuses.shift() ?? 204;
    return new Response(status === 204 ? null : JSON.stringify({ message: "erro com ana@exemplo.ao" }), { status });
  }) as typeof fetch;
  return { impl, seen };
}

test("cliente: pedidos, cabeçalho api-key e respostas aceites", async () => {
  const { impl, seen } = fakeFetch([201, 204, 404, 204]);
  const brevo = createBrevoMarketingContacts({ apiKey: "chave-de-teste", listId: 7 }, impl);
  await brevo.upsertContact(contact());
  await brevo.upsertContact(contact());
  await brevo.removeContact("ana@exemplo.ao");
  await brevo.recordEvent("ana@exemplo.ao", "trial_started");
  assert.deepEqual(seen.map((s) => `${s.method} ${s.url}`), [
    `POST ${BREVO_API_BASE}/contacts`,
    `POST ${BREVO_API_BASE}/contacts`,
    `DELETE ${BREVO_API_BASE}/contacts/ana%40exemplo.ao?identifierType=email_id`,
    `POST ${BREVO_API_BASE}/events`,
  ]);
  assert.ok(seen.every((s) => s.headers["api-key"] === "chave-de-teste"));
  assert.equal(seen[2].body, null);
});

test("cliente: recusa definitiva, falha passageira e erro sem o corpo da resposta", async () => {
  const brevo = (statuses: number[]) => createBrevoMarketingContacts({ apiKey: "k", listId: 7 }, fakeFetch(statuses).impl);
  await assert.rejects(brevo([400]).upsertContact(contact()), (e: Error) => e instanceof MarketingSyncError && e.permanent && !e.message.includes("@"));
  await assert.rejects(brevo([401]).recordEvent("a@b.ao", "trial_started"), (e: Error) => e instanceof MarketingSyncError && e.permanent);
  await assert.rejects(brevo([500]).removeContact("a@b.ao"), (e: Error) => e instanceof MarketingSyncError && !e.permanent);
  await assert.rejects(brevo([429]).upsertContact(contact()), (e: Error) => e instanceof MarketingSyncError && !e.permanent);
  const offline = createBrevoMarketingContacts({ apiKey: "k", listId: 7 }, (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch);
  await assert.rejects(offline.upsertContact(contact()), (e: Error) => e instanceof MarketingSyncError && !e.permanent);
});

test("desligada: recusa tudo sem nenhuma chamada à rede", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("rede proibida nos testes");
  }) as typeof fetch;
  try {
    const disabled = createDisabledMarketingContacts();
    await assert.rejects(disabled.upsertContact(contact()), MarketingDisabledError);
    await assert.rejects(disabled.removeContact("a@b.ao"), MarketingDisabledError);
    await assert.rejects(disabled.recordEvent("a@b.ao", "trial_started"), MarketingDisabledError);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls, 0);
});

// ---- Webhook ----

test("aviso da Brevo: saída e queixa valem «não»; o resto é ignorado", () => {
  assert.deepEqual(parseBrevoWebhook({ event: "unsubscribe", email: " Ana@Exemplo.ao " }), { kind: "opt_out", reason: "unsubscribe", email: "ana@exemplo.ao" });
  assert.deepEqual(parseBrevoWebhook({ event: "unsubscribed", email: "ana@exemplo.ao" }), { kind: "opt_out", reason: "unsubscribe", email: "ana@exemplo.ao" });
  assert.deepEqual(parseBrevoWebhook({ event: "spam", email: "ana@exemplo.ao", reason: "undesired" }), { kind: "opt_out", reason: "complaint", email: "ana@exemplo.ao" });
  assert.deepEqual(parseBrevoWebhook({ event: "opened", email: "ana@exemplo.ao" }), { kind: "ignored", event: "opened" });
  assert.equal(parseBrevoWebhook({ event: "unsubscribe", email: "não é email" }), null);
  assert.equal(parseBrevoWebhook([{ event: "unsubscribe", email: "ana@exemplo.ao" }]), null);
  assert.equal(parseBrevoWebhook({ email: "ana@exemplo.ao" }), null);
});

test("segredo comparado por inteiro", () => {
  assert.equal(sameSecret(SECRET, SECRET), true);
  assert.equal(sameSecret(SECRET.slice(1), SECRET), false);
  assert.equal(sameSecret(null, SECRET), false);
  assert.equal(sameSecret("", ""), false);
});

function webhookRequest(body: unknown, headers: Record<string, string> = { [BREVO_WEBHOOK_HEADER]: SECRET }) {
  return new Request("https://vninvoice.co.ao/api/webhooks/brevo", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

test("webhook: sem autenticação válida é recusado e nada é gravado", async () => {
  const seen: string[] = [];
  const deps = { enabled: true, secret: SECRET, optOut: async (email: string) => (seen.push(email), "recorded" as const) };
  const body = { event: "unsubscribe", email: "ana@exemplo.ao" };
  assert.equal((await handleBrevoWebhook(webhookRequest(body, {}), deps)).status, 401);
  assert.equal((await handleBrevoWebhook(webhookRequest(body, { [BREVO_WEBHOOK_HEADER]: "errado" }), deps)).status, 401);
  assert.equal((await handleBrevoWebhook(webhookRequest(body, { authorization: `Bearer ${SECRET}` }), deps)).status, 401);
  assert.deepEqual(seen, []);
  assert.equal((await handleBrevoWebhook(webhookRequest(body), deps)).status, 200);
  assert.deepEqual(seen, ["ana@exemplo.ao"]);
});

test("webhook: desligado recusa tudo, mesmo com o segredo certo", async () => {
  let called = false;
  const res = await handleBrevoWebhook(webhookRequest({ event: "unsubscribe", email: "ana@exemplo.ao" }), {
    enabled: false,
    secret: SECRET,
    optOut: async () => ((called = true), "recorded" as const),
  });
  assert.equal(res.status, 503);
  assert.equal(called, false);
});

test("webhook: corpo inválido, evento ignorado e falha ao gravar", async () => {
  const ok = { enabled: true, secret: SECRET, optOut: async () => "recorded" as const };
  assert.equal((await handleBrevoWebhook(webhookRequest({ nada: 1 }), ok)).status, 400);
  const ignored: string[] = [];
  const res = await handleBrevoWebhook(webhookRequest({ event: "click", email: "ana@exemplo.ao" }), { ...ok, onIgnored: (e) => ignored.push(e) });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { result: "ignored" });
  assert.deepEqual(ignored, ["click"]);
  const failing = { ...ok, optOut: async () => Promise.reject(new Error("base em baixo")) };
  assert.equal((await handleBrevoWebhook(webhookRequest({ event: "spam", email: "ana@exemplo.ao" }), failing)).status, 500);
});
