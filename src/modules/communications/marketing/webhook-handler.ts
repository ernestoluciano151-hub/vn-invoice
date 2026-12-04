/**
 * Recepção do webhook de marketing da Brevo (docs/brevo.md B1, passo 5): só a saída pelo link e a queixa de spam,
 * que gravam o «não» comercial na app (consent_event com a origem `brevo_webhook`) e põem a saída na fila.
 *
 * Autenticação: a Brevo não assina os avisos (a documentação não fala de assinatura nem de HMAC). Documenta três
 * formas de proteger o endereço (https://developers.brevo.com/docs/secured-webhooks, consultada a 04/12/2026):
 * utilizador e senha no URL, um token «bearer» (sem dizer em que cabeçalho chega) e cabeçalhos próprios, «usados
 * para autenticação». Usa-se a terceira, a única sem ambiguidade: um segredo longo no cabeçalho
 * BREVO_WEBHOOK_HEADER, comparado em tempo constante. Sem esse cabeçalho certo, o pedido é recusado (401) antes
 * de se ler o corpo. Desligada, recusa tudo (503).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { BREVO_WEBHOOK_HEADER } from "./config.ts";
import { parseBrevoWebhook, WEBHOOK_MAX_BYTES, type BrevoOptOutReason } from "./domain/webhook.ts";

export type OptOutResult = "recorded" | "already_out" | "unknown_contact";

export type BrevoWebhookDeps = {
  /** Brevo ligada e com segredo configurado; senão tudo é recusado. */
  enabled: boolean;
  secret: string | null;
  /** Grava o «não» comercial (idempotente) e põe a saída na fila. */
  optOut: (email: string, reason: BrevoOptOutReason) => Promise<OptOutResult>;
  onError?: (error: unknown) => void;
  /** Eventos que não tratamos (só o nome, sem email), para se ver no log do servidor. */
  onIgnored?: (event: string) => void;
};

/** Compara o segredo sem revelar, pelo tempo, quantos caracteres batem. */
export function sameSecret(given: string | null, expected: string): boolean {
  if (!given || !expected) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function handleBrevoWebhook(request: Request, deps: BrevoWebhookDeps): Promise<Response> {
  if (request.method !== "POST") return reply(405, "method_not_allowed");
  if (!deps.enabled || !deps.secret) return reply(503, "marketing_disabled");
  if (!sameSecret(request.headers.get(BREVO_WEBHOOK_HEADER), deps.secret)) return reply(401, "unauthorized");
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return reply(415, "unsupported_media_type");
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > WEBHOOK_MAX_BYTES) return reply(413, "too_large");

  let text: string;
  try {
    text = await request.text();
  } catch {
    return reply(400, "invalid_body");
  }
  if (new TextEncoder().encode(text).byteLength > WEBHOOK_MAX_BYTES) return reply(413, "too_large");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, "invalid_json");
  }
  const notice = parseBrevoWebhook(body);
  if (!notice) return reply(400, "invalid_payload");
  if (notice.kind === "ignored") {
    deps.onIgnored?.(notice.event);
    return reply(200, "ignored");
  }
  try {
    // A resposta não diz se o email é de uma conta: «unknown_contact» e «already_out» respondem o mesmo.
    await deps.optOut(notice.email, notice.reason);
  } catch (error) {
    deps.onError?.(error);
    // Sem a prova gravada, responde erro para a Brevo poder reenviar.
    return reply(500, "not_recorded");
  }
  return reply(200, "received");
}

function reply(status: number, result: string): Response {
  return Response.json({ result }, { status, headers: { "Cache-Control": "no-store" } });
}
