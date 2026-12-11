// Segredos por ficheiro (Docker secrets): `<NOME>_FILE` aponta para o ficheiro; só os nomes da lista.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FILE_SECRETS, SecretFileError, loadSecretFiles } from "../src/lib/server/secret-files.ts";

const files: Record<string, string> = {
  "/run/secrets/turnstile": "0x4AAA-segredo-de-teste\n",
  "/run/secrets/chatwoot": "hmac-de-teste\r\n",
  "/run/secrets/vazio": "\n",
};
const read = (path: string) => {
  if (!(path in files)) throw new Error("ENOENT");
  return files[path];
};

test("lê o segredo do ficheiro e tira a quebra de linha final", () => {
  const env: Record<string, string | undefined> = { TURNSTILE_SECRET_KEY_FILE: "/run/secrets/turnstile", CHATWOOT_HMAC_SECRET_FILE: "/run/secrets/chatwoot" };
  assert.deepEqual(loadSecretFiles(env, read), ["TURNSTILE_SECRET_KEY", "CHATWOOT_HMAC_SECRET"]);
  assert.equal(env.TURNSTILE_SECRET_KEY, "0x4AAA-segredo-de-teste");
  assert.equal(env.CHATWOOT_HMAC_SECRET, "hmac-de-teste");
});

test("sem _FILE, nada muda; um nome fora da lista é ignorado", () => {
  const env: Record<string, string | undefined> = { TURNSTILE_SECRET_KEY: "do-ambiente", OUTRA_COISA_FILE: "/run/secrets/turnstile" };
  assert.deepEqual(loadSecretFiles(env, read), []);
  assert.equal(env.TURNSTILE_SECRET_KEY, "do-ambiente");
  assert.equal(env.OUTRA_COISA, undefined);
});

test("os dois definidos, ficheiro em falta ou vazio: recusa sem mostrar o valor", () => {
  assert.throws(() => loadSecretFiles({ TURNSTILE_SECRET_KEY: "x", TURNSTILE_SECRET_KEY_FILE: "/run/secrets/turnstile" }, read), SecretFileError);
  assert.throws(
    () => loadSecretFiles({ RESEND_API_KEY_FILE: "/run/secrets/nao-existe" }, read),
    (e: Error) => e instanceof SecretFileError && !e.message.includes("/run/secrets"),
  );
  assert.throws(() => loadSecretFiles({ BETTER_AUTH_SECRET_FILE: "/run/secrets/vazio" }, read), /vazio/);
});

test("a lista cobre os segredos do servidor que a produção precisa", () => {
  for (const name of ["DATABASE_URL", "BETTER_AUTH_SECRET", "PLATFORM_AUTH_SECRET", "RESEND_API_KEY", "TURNSTILE_SECRET_KEY", "CHATWOOT_HMAC_SECRET", "CHATWOOT_REPORTS_TOKEN", "EASYPAY_WEBHOOK_SECRET", "BREVO_API_KEY", "BREVO_WEBHOOK_SECRET", "AGT_KEY_ENCRYPTION_KEY"]) {
    assert.ok((FILE_SECRETS as readonly string[]).includes(name), name);
  }
});
