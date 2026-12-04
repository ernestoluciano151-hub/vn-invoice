/**
 * Webhook de marketing da Brevo (Brevo → app). Puro, sem I/O. Só interessam a saída pelo link e a queixa de
 * spam: as duas gravam o «não» comercial na app (docs/brevo.md §2, regra 4). Tudo o resto é ignorado.
 *
 * Fonte: «Marketing webhooks» (https://developers.brevo.com/docs/marketing-webhooks, consultada a 04/12/2026):
 * os exemplos trazem `event` ("unsubscribe" ou "spam") e `email`. A lista de eventos de «Create a webhook»
 * chama ao primeiro `unsubscribed` (https://developers.brevo.com/reference/create-webhook); aceitam-se os dois
 * nomes, porque recusar uma saída verdadeira seria pior do que gravar um «não» a mais. Confirmar com um envio
 * de ensaio na etapa B2.
 */
export const WEBHOOK_MAX_BYTES = 64 * 1024;

export type BrevoOptOutReason = "unsubscribe" | "complaint";
export type BrevoWebhookNotice = { kind: "opt_out"; reason: BrevoOptOutReason; email: string } | { kind: "ignored"; event: string };

const UNSUBSCRIBE_EVENTS = new Set(["unsubscribe", "unsubscribed"]);
const COMPLAINT_EVENTS = new Set(["spam"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Lê um aviso. Só um objecto (o webhook cria-se sem `batched`, cujo formato a documentação não descreve):
 * uma lista ou um corpo sem `event` é inválido.
 */
export function parseBrevoWebhook(body: unknown): BrevoWebhookNotice | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const event = typeof record.event === "string" ? record.event.trim().toLowerCase() : "";
  if (!event) return null;
  const reason: BrevoOptOutReason | null = UNSUBSCRIBE_EVENTS.has(event) ? "unsubscribe" : COMPLAINT_EVENTS.has(event) ? "complaint" : null;
  if (!reason) return { kind: "ignored", event: event.slice(0, 40) };
  const email = typeof record.email === "string" ? record.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email) || email.length > 320) return null;
  return { kind: "opt_out", reason, email };
}
