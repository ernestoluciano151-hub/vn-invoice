// Limpeza dos dados enviados ao Sentry e ao Umami (doc. 02 e doc. 08: «limpeza de dados enviados a terceiros»).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorEvent } from "@sentry/nextjs";
import { redactText, scrubBreadcrumb, scrubEvent, scrubUrl } from "../../src/modules/observability/domain/scrub.ts";

const UUID = "3f2b8c1e-9a4d-4e7f-8b21-6c5d0e9f1a23";

function sample(): ErrorEvent {
  return {
    type: undefined,
    event_id: "e1",
    message: "falhou para ana@empresa.co.ao",
    user: { id: "u1", email: "ana@empresa.co.ao", ip_address: "102.1.2.3" },
    extra: { body: { nif: "5000123456" } },
    tags: { route: "/convite/abcdefghijklmnopqrstuvwxyz123456" },
    transaction: "GET /app/invoices/" + UUID + "?q=5000123456",
    request: {
      method: "POST",
      url: "https://vninvoice.co.ao/api/auth/reset-password/AbCdEf123456GhIjKl7890?callbackURL=/x",
      headers: { cookie: "better-auth.session_token=segredo", "x-forwarded-for": "102.1.2.3" },
      cookies: { "better-auth.session_token": "segredo" },
      data: { password: "x", nif: "5000123456" },
      query_string: "token=abc",
      env: { REMOTE_ADDR: "102.1.2.3" },
    },
    contexts: {
      os: { name: "Linux" },
      runtime: { name: "node" },
      response: { status_code: 500, headers: { "set-cookie": "x" } },
      cliente: { nome: "Ana", nif: "5000123456" },
    },
    exception: {
      values: [
        {
          type: "Error",
          value: "NIF 5000123456 com IBAN AO06 0040 0000 1234 5678 1012 3 e telefone +244 923 456 789",
          stacktrace: { frames: [{ filename: "app.js", function: "emitir", vars: { senha: "x", total: "1000.00" } }] },
        },
        { type: "PrismaClientValidationError", value: "Invalid `prisma.customer.create()` invocation: { name: \"Ana\", nif: \"5000123456\" }" },
      ],
    },
    breadcrumbs: [
      { category: "console", message: "cliente Ana 5000123456" },
      { category: "ui.click", message: "button[aria-label=\"Ana Lda\"]" },
      { category: "fetch", data: { method: "POST", url: "/api/x?nif=5000123456", status_code: 500, request_body: "{\"nif\":1}" } },
      { category: "navigation", data: { from: "/nova-senha?token=abc", to: "/app" } },
    ],
  };
}

test("scrubEvent: tira utilizador, extra, cabeçalhos, cookies, corpo, query e contextos desconhecidos", () => {
  const out = scrubEvent(sample());
  assert.equal(out.user, undefined);
  assert.equal(out.extra, undefined);
  assert.deepEqual(out.request, { method: "POST", url: "https://vninvoice.co.ao/api/auth/reset-password/[token]" });
  assert.deepEqual(Object.keys(out.contexts ?? {}).sort(), ["os", "runtime"]);
  assert.equal(out.transaction, `GET /app/invoices/${UUID}`);
  assert.equal(out.tags?.route, "/convite/[token]");
  assert.equal(out.message, "falhou para [email]");
});

test("scrubEvent: mensagens de erro sem NIF, IBAN nem telefone; Prisma sem a chamada; pilha sem variáveis", () => {
  const [plain, prisma] = scrubEvent(sample()).exception?.values ?? [];
  assert.equal(plain?.value, "NIF [número] com IBAN [iban] e telefone [telefone]");
  assert.equal(plain?.stacktrace?.frames?.[0]?.vars, undefined);
  assert.equal(plain?.stacktrace?.frames?.[0]?.function, "emitir");
  assert.equal(prisma?.type, "PrismaClientValidationError");
  assert.equal(prisma?.value, "[detalhe omitido]");
});

test("scrubEvent: migalhas da consola e dos cliques saem; as outras ficam sem corpo nem query", () => {
  const crumbs = scrubEvent(sample()).breadcrumbs ?? [];
  assert.deepEqual(crumbs.map((b) => b.category), ["fetch", "navigation"]);
  assert.deepEqual(crumbs[0]?.data, { method: "POST", url: "/api/x", status_code: 500 });
  assert.deepEqual(crumbs[1]?.data, { from: "/nova-senha", to: "/app" });
});

test("scrubEvent não altera o evento original", () => {
  const original = sample();
  scrubEvent(original);
  assert.equal(original.user?.email, "ana@empresa.co.ao");
});

test("redactText: emails, NIF de pessoa, números longos, JWT e chaves; UUID e caminhos ficam", () => {
  assert.equal(redactText("contacto: a.b+c@x.ao"), "contacto: [email]");
  assert.equal(redactText("BI/NIF 004563217LA041"), "BI/NIF [nif]");
  assert.equal(redactText("conta 12345678901"), "conta [número]");
  assert.equal(redactText("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl"), "[token]");
  assert.equal(redactText("re_1234567890abcdefghijABCDEFGHIJ12"), "[token]");
  assert.equal(redactText(`documento ${UUID}`), `documento ${UUID}`);
  assert.equal(redactText("/backoffice/pagamentos/conciliacao/detalhe"), "/backoffice/pagamentos/conciliacao/detalhe");
  assert.equal(redactText("valor 1500.00 em 2026-11-05"), "valor 1500.00 em 2026-11-05");
  assert.equal(redactText("pedido a https://api.x/charges?ref=1&k=2 falhou"), "pedido a https://api.x/charges falhou");
  assert.ok(redactText("x".repeat(2000)).length <= 501);
});

test("scrubUrl: sem query, fragmento, credenciais nem tokens no caminho", () => {
  assert.equal(scrubUrl("https://user:pass@vninvoice.co.ao/a?b=1#c"), "https://vninvoice.co.ao/a");
  assert.equal(scrubUrl("/convite/xyz"), "/convite/[token]");
  assert.equal(scrubUrl("/verify-email/abc?x=1"), "/verify-email/[token]");
  assert.equal(scrubUrl(`/app/invoices/${UUID}`), `/app/invoices/${UUID}`);
  assert.equal(scrubUrl("/x/AbCdEfGhIjKlMnOpQrStUv"), "/x/[token]");
  assert.equal(scrubUrl("/app/subscription"), "/app/subscription");
});

test("scrubBreadcrumb: devolve null para consola e interface", () => {
  assert.equal(scrubBreadcrumb({ category: "console", message: "x" }), null);
  assert.equal(scrubBreadcrumb({ category: "ui.input" }), null);
  assert.deepEqual(scrubBreadcrumb({ category: "http", message: "GET https://api.x/y?k=1" }), { category: "http", message: "GET https://api.x/y" });
});
