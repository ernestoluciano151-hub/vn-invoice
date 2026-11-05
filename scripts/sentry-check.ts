// Ensaio da limpeza do Sentry (Fase 8, doc. 08): envia UM erro de teste pelo SDK real, com as opções e o
// `beforeSend` da aplicação, cheio de dados fictícios que têm de desaparecer (email, NIF, IBAN, telefone, token,
// cabeçalhos, cookies, utilizador). Depois confere-se no Sentry que o evento chegou sem eles.
//
//   SENTRY_ENABLED=true SENTRY_DSN=<dsn> SENTRY_ENVIRONMENT=development node scripts/sentry-check.ts
//
// No servidor de produção: `docker compose --env-file app.env run --rm tools sentry-check` (usa o app.env).
// Não lê a base nem segredos. Os dados do erro são inventados.
import * as Sentry from "@sentry/nextjs";
import { serverSentryOptions } from "../src/modules/observability/sentry-options.ts";

const options = serverSentryOptions(process.env);
if (!options) {
  console.error("Sentry desligado: defina SENTRY_ENABLED=true e SENTRY_DSN.");
  process.exit(2);
}
Sentry.init(options);

const marker = `ensaio-limpeza-${new Date().toISOString()}`;
Sentry.setUser({ id: "u-ensaio", email: "ana.ensaio@exemplo.co.ao", ip_address: "102.1.2.3" });
Sentry.setExtra("corpo", { nif: "5000123456", senha: "nao-deve-chegar" });
Sentry.addBreadcrumb({ category: "console", message: "cliente Ana Ensaio 5000123456" });
Sentry.addBreadcrumb({ category: "fetch", data: { method: "POST", url: "https://api.exemplo.test/cobrancas?nif=5000123456", status_code: 500 } });

const error = new Error(
  `${marker}: falhou para ana.ensaio@exemplo.co.ao, NIF 5000123456, IBAN AO06 0040 0000 1234 5678 1012 3, ` +
    "telefone +244 923 456 789, token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
);
const eventId = Sentry.captureException(error, {
  // O que um pedido real traria: o SDK já não o recolhe, e a limpeza tira-o se aparecer.
  captureContext: { tags: { ensaio: "limpeza" } },
});
const sent = await Sentry.flush(10_000);
console.log(sent ? `Enviado. Procure no Sentry o evento ${eventId} (${marker}).` : "Não foi possível enviar dentro de 10 s.");
process.exit(sent ? 0 : 1);
