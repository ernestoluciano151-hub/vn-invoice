// Regras puras da conta: mensagens, senhas, regresso seguro, slug da empresa e modelos de email.
import { test } from "node:test";
import assert from "node:assert/strict";
import { authErrorMessage, initials, looksLikeEmail, passwordProblem, safeReturnPath } from "../../src/modules/identity/messages.ts";
import { companySlug } from "../../src/modules/tenancy/domain/slug.ts";
import {
  escapeHtml,
  invitationEmail,
  passwordChangedEmail,
  resetPasswordEmail,
  verificationEmail,
} from "../../src/modules/communications/email/templates.ts";
import { createEmailSender, EmailNotConfiguredError, loadEmailConfig } from "../../src/modules/communications/email/sender.ts";

test("o regresso depois de entrar só aceita caminhos internos", () => {
  assert.equal(safeReturnPath("/app/invoices"), "/app/invoices");
  assert.equal(safeReturnPath(undefined), "/app/dashboard");
  assert.equal(safeReturnPath("https://atacante.example"), "/app/dashboard");
  assert.equal(safeReturnPath("//atacante.example"), "/app/dashboard");
  assert.equal(safeReturnPath("/\\atacante.example"), "/app/dashboard");
});

test("senhas: mínimo de 6 caracteres e confirmação igual", () => {
  assert.match(passwordProblem("curta")!, /6 caracteres/);
  assert.equal(passwordProblem("seis66", "seis66"), null, "6 caracteres já chegam");
  assert.equal(passwordProblem("x".repeat(64)), null, "64 caracteres ainda passam");
  assert.match(passwordProblem("x".repeat(65))!, /64 caracteres/);
  assert.match(passwordProblem("senha-comprida-1", "outra-senha-1")!, /não são iguais/);
  assert.equal(passwordProblem("senha-comprida-1", "senha-comprida-1"), null);
});

test("erros do Better Auth viram mensagens em português", () => {
  assert.match(authErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }), /email ou a senha/);
  assert.match(authErrorMessage({ status: 429 }), /muitas tentativas/);
  assert.match(authErrorMessage({ status: 403 }), /confirmou o seu email/);
  assert.match(authErrorMessage({ code: "CODIGO_NOVO", status: 500 }), /Não foi possível/);
  assert.match(authErrorMessage(null), /Não foi possível/);
});

test("validação simples de email", () => {
  assert.equal(looksLikeEmail("geral@empresa.co.ao"), true);
  assert.equal(looksLikeEmail("geral@empresa"), false);
  assert.equal(looksLikeEmail("sem arroba.ao"), false);
});

test("slug da empresa sem acentos nem símbolos, com sufixo aleatório", () => {
  assert.equal(companySlug("Versão de Negócios, Lda.", () => "ab12cd"), "versao-de-negocios-lda-ab12cd");
  assert.equal(companySlug("***", () => "x1"), "empresa-x1");
  assert.match(companySlug("Empresa Teste"), /^empresa-teste-[a-z0-9]{6}$/);
});

test("os emails escapam o nome e só aceitam links http(s)", () => {
  const email = verificationEmail({ name: "<script>x</script>", url: "https://vninvoice.co.ao/verify?token=abc" });
  assert.equal(email.html.includes("<script>"), false);
  assert.ok(email.html.includes(escapeHtml("<script>x</script>")));
  assert.ok(email.text.includes("https://vninvoice.co.ao/verify?token=abc"));
  assert.throws(() => resetPasswordEmail({ name: "Ana", url: "javascript:alert(1)" }));
});

test("os textos dos emails não usam travessões", () => {
  const all = [
    verificationEmail({ name: "Ana", url: "https://a.example/v" }),
    resetPasswordEmail({ name: "Ana", url: "https://a.example/r" }),
    passwordChangedEmail({ name: "Ana" }),
    invitationEmail({ inviterName: "Rui", companyName: "Empresa", url: "https://a.example/c" }),
  ];
  for (const e of all) assert.equal(/[—–]/.test(e.subject + e.text), false, e.subject);
});

test("sem chave do Resend o envio falha com erro claro, nunca finge sucesso", async () => {
  const config = loadEmailConfig({ RESEND_API_KEY: "", EMAIL_FROM: "" });
  assert.deepEqual(config, { missing: ["RESEND_API_KEY", "EMAIL_FROM"] });
  await assert.rejects(
    createEmailSender(config).send({ to: "a@b.ao", subject: "s", html: "h", text: "t" }),
    EmailNotConfiguredError,
  );
});

test("iniciais do avatar: primeira e última palavra", () => {
  assert.equal(initials("Ana Maria Costa"), "AC");
  assert.equal(initials("ernesto"), "E");
  assert.equal(initials("  Élia   Santos "), "ÉS");
  assert.equal(initials(""), "?");
});
