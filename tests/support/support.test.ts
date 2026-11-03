import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatwootConfigError, loadChatwootConfig } from "../../src/modules/support/config.ts";
import { identifierHash, supportAttributes, supportIdentity } from "../../src/modules/support/domain/identity.ts";

const context = {
  userId: "user-123",
  userName: "Ana Teste",
  tenantId: "org-456",
  tenantName: "Empresa Teste, Lda",
  roleLabel: "Operador",
};

test("identifier_hash é HMAC-SHA256 em hexadecimal (vector 2 do RFC 4231)", () => {
  assert.equal(
    identifierHash("what do ya want for nothing?", "Jefe"),
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
  );
});

test("a identidade assina o id interno, não o email, e outra chave dá outro hash", () => {
  const identity = supportIdentity(context, "chave-a");
  assert.equal(identity.identifier, "user-123");
  assert.equal(identity.identifierHash, identifierHash("user-123", "chave-a"));
  assert.notEqual(identity.identifierHash, supportIdentity(context, "chave-b").identifierHash);
  assert.equal(identity.name, "Ana Teste");
});

test("os atributos enviados são só os da lista fechada", () => {
  const extra = { ...context, taxId: "5000000000", userEmail: "ana@example.com", secret: "x" };
  const attributes = supportAttributes(extra);
  assert.deepEqual(Object.keys(attributes).sort(), ["empresa", "empresa_id", "papel"]);
  assert.deepEqual(attributes, { empresa_id: "org-456", empresa: "Empresa Teste, Lda", papel: "Operador" });
  assert.ok(!JSON.stringify(supportIdentity(extra, "k")).includes("5000000000"));
  assert.ok(!JSON.stringify(supportIdentity(extra, "k")).includes("ana@example.com"));
});

test("desligado por omissão", () => {
  assert.deepEqual(loadChatwootConfig({}), { enabled: false });
  assert.deepEqual(loadChatwootConfig({ CHATWOOT_ENABLED: "1", CHATWOOT_BASE_URL: "http://x" }), { enabled: false });
});

test("ligado exige endereço, token do site e chave HMAC", () => {
  assert.throws(() => loadChatwootConfig({ CHATWOOT_ENABLED: "true" }), (error: unknown) => {
    assert.ok(error instanceof ChatwootConfigError);
    assert.match(error.message, /CHATWOOT_BASE_URL, CHATWOOT_WEBSITE_TOKEN, CHATWOOT_HMAC_SECRET/);
    return true;
  });
  assert.throws(
    () => loadChatwootConfig({ CHATWOOT_ENABLED: "true", CHATWOOT_BASE_URL: "não é url", CHATWOOT_WEBSITE_TOKEN: "t", CHATWOOT_HMAC_SECRET: "s" }),
    ChatwootConfigError,
  );
});

test("normaliza o endereço e exige https em produção", () => {
  const env = { CHATWOOT_ENABLED: "true", CHATWOOT_BASE_URL: "http://localhost:3100/", CHATWOOT_WEBSITE_TOKEN: "t", CHATWOOT_HMAC_SECRET: "s" };
  assert.deepEqual(loadChatwootConfig(env), { enabled: true, baseUrl: "http://localhost:3100", websiteToken: "t", hmacSecret: "s" });
  assert.throws(() => loadChatwootConfig({ ...env, NODE_ENV: "production" }), /https/);
  assert.equal(
    loadChatwootConfig({ ...env, NODE_ENV: "production", CHATWOOT_BASE_URL: "https://suporte.example.ao" }).enabled,
    true,
  );
});
