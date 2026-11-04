// Indicadores do Chatwoot no backoffice (doc. 03 §3.5): configuração, pedidos e leitura das respostas.
// Fetch falso: nenhuma chamada ao Chatwoot.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ChatwootReportsError, fetchSupportIndicators, formatDuration, loadChatwootReportsConfig } from "../../src/modules/support/reports.ts";

const ENV = { CHATWOOT_ENABLED: "true", CHATWOOT_BASE_URL: "https://suporte.exemplo.ao/", CHATWOOT_ACCOUNT_ID: "1", CHATWOOT_REPORTS_TOKEN: "token-de-teste-123" };

describe("relatórios do Chatwoot: configuração", () => {
  test("desligado ou incompleto diz o que falta, sem valores", () => {
    assert.deepEqual(loadChatwootReportsConfig({}), { ready: false, missing: ["CHATWOOT_ENABLED"] });
    const partial = loadChatwootReportsConfig({ ...ENV, CHATWOOT_REPORTS_TOKEN: "" });
    assert.deepEqual(partial, { ready: false, missing: ["CHATWOOT_REPORTS_TOKEN"] });
    assert.equal(loadChatwootReportsConfig({ ...ENV, CHATWOOT_ACCOUNT_ID: "abc" }).ready, false);
    assert.equal(loadChatwootReportsConfig({ ...ENV, CHATWOOT_BASE_URL: "http://suporte.exemplo.ao", NODE_ENV: "production" }).ready, false);
  });

  test("completo fica com a origem, sem barra no fim", () => {
    assert.deepEqual(loadChatwootReportsConfig(ENV), { ready: true, baseUrl: "https://suporte.exemplo.ao", accountId: "1", token: "token-de-teste-123" });
  });
});

describe("relatórios do Chatwoot: pedidos", () => {
  const config = { ready: true as const, baseUrl: "https://suporte.exemplo.ao", accountId: "7", token: "token-de-teste-123" };
  const now = new Date("2026-11-05T12:00:00Z");

  test("pede o resumo dos últimos 7 dias em segundos e as conversas da conta, com o token no cabeçalho", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const fake = async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
      if (url.includes("/summary"))
        return Response.json({ conversations_count: 12, resolutions_count: 9, avg_first_response_time: "330.5", avg_resolution_time: 7200, previous: { conversations_count: 8, avg_first_response_time: null } });
      return Response.json({ open: 3, unattended: 1, unassigned: 2 });
    };
    const result = await fetchSupportIndicators(config, { fetch: fake, now });
    const until = now.getTime() / 1000;
    const summary = new URL(calls.find((c) => c.url.includes("/summary"))!.url);
    assert.equal(summary.pathname, "/api/v2/accounts/7/reports/summary");
    assert.deepEqual(Object.fromEntries(summary.searchParams), { type: "account", since: String(until - 7 * 86_400), until: String(until) });
    assert.equal(new URL(calls.find((c) => c.url.includes("/conversations"))!.url).search, "?type=account");
    assert.ok(calls.every((c) => c.auth === "Bearer token-de-teste-123"));
    assert.deepEqual(
      { open: result.open, unattended: result.unattended, unassigned: result.unassigned, current: result.current, previous: result.previous },
      {
        open: 3,
        unattended: 1,
        unassigned: 2,
        current: { conversations: 12, resolutions: 9, avgFirstResponse: 330.5, avgResolution: 7200 },
        previous: { conversations: 8, resolutions: null, avgFirstResponse: null, avgResolution: null },
      },
    );
  });

  test("um erro diz o passo e o código, nunca o token nem o corpo", async () => {
    const fake = async (url: string) => (url.includes("/summary") ? new Response("segredo no corpo token-de-teste-123", { status: 401 }) : Response.json({}));
    await assert.rejects(fetchSupportIndicators(config, { fetch: fake, now }), (error) => {
      assert.ok(error instanceof ChatwootReportsError);
      assert.equal(error.status, 401);
      assert.doesNotMatch(error.message, /token-de-teste|segredo|suporte\.exemplo/);
      return true;
    });
    await assert.rejects(fetchSupportIndicators(config, { fetch: async () => { throw new Error("ECONNREFUSED token-de-teste-123"); }, now }), (error) => {
      assert.ok(error instanceof ChatwootReportsError && error.status === null);
      assert.doesNotMatch(error.message, /token-de-teste/);
      return true;
    });
  });
});

test("durações legíveis", () => {
  assert.equal(formatDuration(null), "Sem dados");
  assert.equal(formatDuration(30), "30 s");
  assert.equal(formatDuration(45 * 60), "45 min");
  assert.equal(formatDuration(2 * 3600 + 5 * 60), "2 h 5 min");
  assert.equal(formatDuration(3 * 86_400), "3 dias");
});
