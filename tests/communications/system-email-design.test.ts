// Emails do sistema no desenho «Eco-Suave Corporativa» (D-40), com a moldura dos emails dos documentos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOC_COLORS } from "../../src/lib/design/document-tokens.ts";
import {
  existingAccountAttemptEmail,
  invitationEmail,
  passwordChangedEmail,
  platformAlertEmail,
  platformPasswordChangedEmail,
  platformPasswordLinkEmail,
  resetPasswordEmail,
  subscriptionNoticeEmail,
  verificationEmail,
} from "../../src/modules/communications/email/templates.ts";

const url = "https://vninvoice.co.ao/verify?token=abc&callbackURL=%2Fapp";

const all = [
  { tag: "Conta", email: verificationEmail({ name: "Ana", url }) },
  { tag: "Segurança", email: resetPasswordEmail({ name: "Ana", url }) },
  { tag: "Segurança", email: passwordChangedEmail({ name: "Ana" }) },
  { tag: "Convite", email: invitationEmail({ inviterName: "Rui", companyName: "Empresa", url }) },
  {
    tag: "Segurança",
    email: existingAccountAttemptEmail({ name: "Ana", reason: "email", when: "13 de dezembro de 2026 às 10:00", twoFactorEnabled: true, accountUrl: url }),
  },
  { tag: "Subscrição", email: subscriptionNoticeEmail({ companyName: "Empresa", subject: "Aviso de {empresa}", paragraphs: ["O trial de {empresa} acaba amanhã."], url }) },
  { tag: "Backoffice", email: platformPasswordLinkEmail({ name: "Ana", url, firstTime: true }) },
  { tag: "Backoffice", email: platformPasswordChangedEmail({ name: "Ana" }) },
  { tag: "Backoffice", email: platformAlertEmail({ subject: "Os pagamentos estão a falhar", paragraphs: ["Aviso."], url }) },
];

test("todos os emails do sistema usam a moldura Eco-Suave, com a etiqueta do assunto", () => {
  for (const { tag, email } of all) {
    assert.ok(email.html.startsWith("<!DOCTYPE html>"), email.subject);
    assert.ok(email.html.includes(`background-color:${DOC_COLORS.accent}`), `filete azul: ${email.subject}`);
    assert.ok(email.html.includes(`>${tag}</span>`), `etiqueta ${tag}: ${email.subject}`);
    assert.ok(email.html.includes('src="https://vninvoice.co.ao/brand/vn-invoice-icon.png"'), `logótipo: ${email.subject}`);
    assert.ok(email.html.includes("Versão de Negócios · VN INVOICE"), `rodapé: ${email.subject}`);
    assert.ok(!/[—–]/.test(email.subject + email.text + email.html), `sem travessões: ${email.subject}`);
  }
});

test("o assunto entra no texto de pré-visualização e no título, e o primeiro parágrafo na pré-visualização", () => {
  const email = verificationEmail({ name: "Ana", url });
  assert.ok(email.html.includes(`<title>${email.subject}</title>`));
  assert.ok(email.html.includes("Falta só um passo para começar a usar o VN INVOICE."));
});

test("o botão funciona no Outlook e o link aparece por extenso, escapado uma só vez", () => {
  const email = verificationEmail({ name: "Ana", url });
  assert.ok(email.html.includes("v:roundrect"), "versão VML para o Outlook");
  assert.ok(email.html.includes('href="https://vninvoice.co.ao/verify?token=abc&amp;callbackURL=%2Fapp"'));
  assert.ok(!email.html.includes("&amp;amp;"), "sem escape duplo");
  assert.ok(email.html.includes("Se o botão não abrir, copie este endereço para o navegador"));
  assert.ok(email.text.includes(`Confirmar email: ${url}`), "o texto simples leva o link tal como veio");
});

test("sem botão, não aparece nem o botão nem o endereço de reserva", () => {
  const email = passwordChangedEmail({ name: "Ana" });
  assert.ok(!email.html.includes("v:roundrect"));
  assert.ok(!email.html.includes("copie este endereço"));
});

test("links que não são http(s) continuam recusados", () => {
  assert.throws(() => verificationEmail({ name: "Ana", url: "javascript:alert(1)" }));
  assert.throws(() => invitationEmail({ inviterName: "Rui", companyName: "E", url: "data:text/html,x" }));
});
