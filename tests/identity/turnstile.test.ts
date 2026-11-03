// Turnstile: desligado por omissão, configuração incompleta falha logo, chaves de teste nunca em produção.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTurnstileConfig, publicTurnstile, TurnstileConfigError } from "../../src/modules/identity/turnstile-config.ts";

const TEST_SITE = "1x00000000000000000000AA";
const TEST_SECRET = "1x0000000000000000000000000000000AA";

test("sem TURNSTILE_ENABLED=true fica desligado e o browser não recebe nada", () => {
  const config = loadTurnstileConfig({ TURNSTILE_SITE_KEY: TEST_SITE, TURNSTILE_SECRET_KEY: TEST_SECRET });
  assert.deepEqual(config, { enabled: false });
  assert.equal(publicTurnstile(config), null);
});

test("ligado sem chaves é erro de configuração, nunca desliga em silêncio", () => {
  assert.throws(() => loadTurnstileConfig({ TURNSTILE_ENABLED: "true", TURNSTILE_SITE_KEY: TEST_SITE }), TurnstileConfigError);
});

test("chaves de teste: só em desenvolvimento, sem verificação de domínio", () => {
  const env = { TURNSTILE_ENABLED: "true", TURNSTILE_SITE_KEY: TEST_SITE, TURNSTILE_SECRET_KEY: TEST_SECRET, BETTER_AUTH_URL: "http://localhost:3000" };
  const dev = loadTurnstileConfig(env);
  assert.equal(dev.enabled && dev.testKeys, true);
  assert.equal(dev.enabled && dev.allowedHostnames, undefined);
  assert.deepEqual(publicTurnstile(dev), { siteKey: TEST_SITE });
  assert.throws(() => loadTurnstileConfig({ ...env, NODE_ENV: "production" }), TurnstileConfigError);
});

test("chaves reais verificam o domínio da app", () => {
  const config = loadTurnstileConfig({
    TURNSTILE_ENABLED: "true",
    TURNSTILE_SITE_KEY: "0x4AAAAAAAreal",
    TURNSTILE_SECRET_KEY: "0x4AAAAAAAsecret",
    BETTER_AUTH_URL: "https://app.vninvoice.co.ao",
    NODE_ENV: "production",
  });
  assert.deepEqual(config.enabled && config.allowedHostnames, ["app.vninvoice.co.ao"]);
});
