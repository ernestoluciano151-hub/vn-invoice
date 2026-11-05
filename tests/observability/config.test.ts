// Interruptores e opções do Sentry e do Umami (Fase 8): desligados por omissão, nada recolhido pelo SDK.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DATA_COLLECTION, TUNNEL_ROUTE, clientSentryOptions, serverSentryOptions } from "../../src/modules/observability/sentry-options.ts";
import { UmamiConfigError, isPublicPath, loadUmamiConfig, safeUmamiConfig } from "../../src/modules/observability/umami-config.ts";
import { buildCsp } from "../../src/lib/security/csp.ts";

const DSN = "https://abc123@o1.ingest.de.sentry.io/42";

test("Sentry no servidor: desligado sem SENTRY_ENABLED=true ou com DSN inválido", () => {
  assert.equal(serverSentryOptions({ SENTRY_DSN: DSN }), null);
  assert.equal(serverSentryOptions({ SENTRY_ENABLED: "true" }), null);
  assert.equal(serverSentryOptions({ SENTRY_ENABLED: "true", SENTRY_DSN: "http://abc@o1.ingest.sentry.io/1" }), null);
  assert.equal(serverSentryOptions({ SENTRY_ENABLED: "true", SENTRY_DSN: "https://o1.ingest.sentry.io/1" }), null);
});

test("Sentry no servidor: ligado com a limpeza e sem recolha automática", () => {
  const options = serverSentryOptions({ SENTRY_ENABLED: "true", SENTRY_DSN: DSN, APP_VERSION: "03bbb46" });
  assert.ok(options);
  assert.equal(options.dsn, DSN);
  assert.equal(options.release, "03bbb46");
  assert.equal(options.environment, "production");
  assert.equal(options.enableLogs, false);
  assert.equal(options.dataCollection, DATA_COLLECTION);
  // Cada categoria que o SDK v11 recolhe por omissão fica desligada.
  for (const [key, value] of Object.entries(DATA_COLLECTION)) {
    if (Array.isArray(value)) assert.deepEqual(value, [], key);
    else if (typeof value === "object") assert.ok(Object.values(value).every((v) => v === false), key);
    else assert.equal(value, false, key);
  }
  const sent = options.beforeSend({ type: undefined, user: { email: "a@b.ao" }, request: { url: "/x?nif=1", headers: { a: "b" } } });
  assert.equal(sent.user, undefined);
  assert.deepEqual(sent.request, { url: "/x" });
  assert.equal(options.beforeBreadcrumb({ category: "console", message: "x" }), null);
});

test("Sentry no browser: só com o DSN da construção, sempre pelo túnel", () => {
  assert.equal(clientSentryOptions({}), null);
  const options = clientSentryOptions({ NEXT_PUBLIC_SENTRY_DSN: DSN });
  assert.equal(options?.tunnel, TUNNEL_ROUTE);
  assert.equal(options?.release, undefined);
});

const UMAMI = {
  UMAMI_ENABLED: "true",
  UMAMI_WEBSITE_ID: "effa5e22-cc0b-4d46-a469-d5f03b74abdc",
  UMAMI_SCRIPT_URL: "https://cloud.umami.is/script.js",
  UMAMI_HOST_URL: "https://gateway.umami.is",
  UMAMI_DOMAINS: "vninvoice.co.ao",
};

test("Umami: desligado por omissão; ligado devolve as origens para a CSP", () => {
  assert.equal(loadUmamiConfig({}), null);
  const config = loadUmamiConfig(UMAMI);
  assert.equal(config?.scriptOrigin, "https://cloud.umami.is");
  assert.equal(config?.hostOrigin, "https://gateway.umami.is");
  assert.equal(config?.domains, "vninvoice.co.ao");
});

test("Umami: configuração incompleta é recusada e, nas páginas, desliga em vez de partir", () => {
  assert.throws(() => loadUmamiConfig({ ...UMAMI, UMAMI_WEBSITE_ID: "x" }), UmamiConfigError);
  assert.throws(() => loadUmamiConfig({ ...UMAMI, UMAMI_SCRIPT_URL: "http://cloud.umami.is/script.js" }), UmamiConfigError);
  assert.throws(() => loadUmamiConfig({ ...UMAMI, UMAMI_DOMAINS: "" }), UmamiConfigError);
  assert.throws(() => loadUmamiConfig({ ...UMAMI, UMAMI_DOMAINS: "vninvoice.co.ao, <script>" }), UmamiConfigError);
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(safeUmamiConfig({ ...UMAMI, UMAMI_HOST_URL: "" }), null);
  } finally {
    console.error = original;
  }
});

test("CSP: as origens do Umami só entram quando ligado (script e envio, nunca molduras)", () => {
  const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
  const off = buildCsp({ nonce: "n", dev: false });
  assert.ok(!off.includes("umami"));
  const on = buildCsp({ nonce: "n", dev: false, analytics: { scriptOrigin: "https://cloud.umami.is", hostOrigin: "https://gateway.umami.is" } });
  assert.ok(directive(on, "script-src").includes("https://cloud.umami.is"));
  assert.ok(directive(on, "connect-src").includes("https://gateway.umami.is"));
  assert.ok(!directive(on, "frame-src").includes("umami"));
});

test("Umami: só as páginas públicas contam, a app, o backoffice e a criação da empresa não", () => {
  for (const path of ["/entrar", "/entrar/dois-passos", "/registar", "/recuperar-senha", "/nova-senha", "/convite/abc", "/termos"]) {
    assert.equal(isPublicPath(path), true, path);
  }
  for (const path of ["/", "/app", "/app/invoices/1", "/backoffice", "/criar-empresa", "/aceitar-termos", "/entrarx", "/termosx"]) {
    assert.equal(isPublicPath(path), false, path);
  }
});
