// Alerta ao dono da conta quando alguém tenta registar-se com o seu email ou NIF (D-26).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existingAccountAttemptEmail } from "../../src/modules/communications/email/templates.ts";

const base = { name: "Ana", when: "4 de novembro de 2026 às 10:15", accountUrl: "https://app.exemplo.ao/entrar?voltar=/app/conta" };

test("sem verificação em dois passos, o email pede para a activar", () => {
  const email = existingAccountAttemptEmail({ ...base, reason: "email", twoFactorEnabled: false });
  assert.match(email.subject, /seu email/);
  assert.match(email.text, /Se foi você, está tudo bem/);
  assert.match(email.text, /altere a sua senha/);
  assert.match(email.text, /verificação em dois passos ainda não está activa/);
  assert.match(email.text, /Entrar na minha conta: https:\/\/app\.exemplo\.ao\/entrar\?voltar=\/app\/conta/);
  assert.ok(!email.text.includes("—"), "sem travessões");
});

test("com a verificação activa, não pede para a activar; o NIF não aparece no email", () => {
  const email = existingAccountAttemptEmail({ ...base, reason: "tax_id", twoFactorEnabled: true });
  assert.match(email.subject, /NIF da sua conta/);
  assert.ok(!email.text.includes("dois passos"));
  assert.ok(!/\d{9}/.test(email.text), "nenhum número de NIF");
});

test("o nome entra escapado no HTML", () => {
  const email = existingAccountAttemptEmail({ ...base, name: "<b>Ana</b>", reason: "email", twoFactorEnabled: false });
  assert.ok(!email.html.includes("<b>Ana</b>"));
  assert.ok(email.html.includes("&lt;b&gt;Ana&lt;/b&gt;"));
});
