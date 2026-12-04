// Email «Pagamento recebido» (texto aprovado pelo responsável a 03/12/2026): compra ou upgrade, renovação,
// referência, frase da factura, hora de Luanda e o modelo com o nome da empresa escapado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { subscriptionNoticeEmail } from "../../src/modules/communications/email/templates.ts";
import { PAYMENT_RECEIVED_NOT_INVOICE, paymentReceivedMessage } from "../../src/modules/subscriptions/domain/payment-received.ts";

// O pagamento real do ensaio D-34: 12:27 em Luanda (UTC+1).
const paidAt = new Date("2026-12-03T11:27:28Z");

test("compra ou upgrade: o plano começa logo", () => {
  const m = paymentReceivedMessage({
    planName: "Start",
    duration: "MONTHLY",
    amount: "6.500,00 Kz",
    paidAt,
    startsAt: paidAt,
    endsAt: new Date("2027-01-03T11:27:28Z"),
    reference: { entity: "11620", number: "945269629" },
  });
  assert.equal(m.subject, "Pagamento recebido: plano Start de {empresa} activo");
  assert.deepEqual(m.paragraphs, [
    "Recebemos o pagamento de 6.500,00 Kz de {empresa} no VN INVOICE, feito a 3 de dezembro de 2026 às 12:27.",
    "O plano Start (1 mês) já está activo e está pago até 3 de janeiro de 2027. Não precisa de enviar comprovativos.",
    "Referência paga: entidade 11620, referência 945269629.",
    PAYMENT_RECEIVED_NOT_INVOICE,
  ]);
});

test("renovação ou mudança para depois do período actual", () => {
  const m = paymentReceivedMessage({
    planName: "Pro",
    duration: "QUARTERLY",
    amount: "24.000,00 Kz",
    paidAt,
    startsAt: new Date("2026-12-20T11:00:00Z"),
    endsAt: new Date("2027-03-20T11:00:00Z"),
    reference: { entity: "11620", number: "123456789" },
  });
  assert.equal(m.subject, "Pagamento recebido: subscrição de {empresa} renovada");
  assert.equal(
    m.paragraphs[1],
    "O plano Pro (3 meses) começa a 20 de dezembro de 2026, quando o período actual terminar, e fica pago até 20 de março de 2027. Até lá, tudo continua como está. Não precisa de enviar comprovativos.",
  );
});

test("sem referência (outro canal) não há a linha da referência; a frase da factura vai sempre", () => {
  const m = paymentReceivedMessage({ planName: "Max", duration: "ANNUAL", amount: "108.000,00 Kz", paidAt, startsAt: paidAt, endsAt: paidAt, reference: null });
  assert.equal(m.paragraphs.length, 3);
  assert.ok(!m.paragraphs.some((p) => p.startsWith("Referência")));
  assert.equal(m.paragraphs.at(-1), "Este email confirma o pagamento e não substitui a factura.");
});

test("hora de Luanda mesmo perto da meia-noite UTC", () => {
  const late = new Date("2026-12-03T23:30:00Z");
  const m = paymentReceivedMessage({ planName: "Start", duration: "MONTHLY", amount: "6.500,00 Kz", paidAt: late, startsAt: late, endsAt: late, reference: null });
  assert.match(m.paragraphs[0], /feito a 4 de dezembro de 2026 às 00:30\./);
});

test("sem travessões e o nome da empresa entra escapado no email", () => {
  const m = paymentReceivedMessage({ planName: "Start", duration: "MONTHLY", amount: "6.500,00 Kz", paidAt, startsAt: paidAt, endsAt: paidAt, reference: null });
  assert.ok(![m.subject, ...m.paragraphs].some((t) => /[–—]/.test(t)));
  const email = subscriptionNoticeEmail({ companyName: "<b>A & B</b>\nLda", subject: m.subject, paragraphs: m.paragraphs, url: "https://vninvoice.co.ao/app/subscription" });
  assert.equal(email.subject, "Pagamento recebido: plano Start de <b>A & B</b> Lda activo");
  assert.ok(email.html.includes("&lt;b&gt;A &amp; B&lt;/b&gt;"));
  assert.ok(!email.html.includes("<b>A"));
  assert.ok(email.text.includes("Ver a subscrição: https://vninvoice.co.ao/app/subscription"));
});
