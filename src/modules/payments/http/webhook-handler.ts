/**
 * Recepção do webhook da EasyPay (doc. 05 §9, regra 3): lê, valida, guarda e responde logo. A decisão
 * (reconsultar a cobrança na API e, só com `Success`, activar) corre depois da resposta, em `afterResponse`.
 *
 * A documentação da AppyPay não descreve assinatura do webhook (E-01). Por isso o webhook não é confiado: um
 * pedido falso só consegue pôr um evento na lista e provocar uma consulta à API, que diz a verdade.
 */
import { parseWebhook, WEBHOOK_MAX_BYTES, type WebhookNotice } from "../easypay/webhook.ts";

export type WebhookDeps = {
  /** Pagamentos desligados ou sem a API configurada: recusa (a EasyPay volta a tentar, se reenviar). */
  enabled: boolean;
  record: (notice: WebhookNotice) => Promise<{ attemptId: string | null }>;
  settle: (attemptId: string, notice: WebhookNotice) => Promise<unknown>;
  afterResponse: (task: () => Promise<void>) => void;
  onError?: (stage: "record" | "settle", error: unknown) => void;
};

export async function handleWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  if (request.method !== "POST") return reply(405, "method_not_allowed");
  if (!deps.enabled) return reply(503, "payments_unavailable");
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
  const notice = parseWebhook(body);
  if (!notice) return reply(400, "invalid_payload");

  let attemptId: string | null;
  try {
    ({ attemptId } = await deps.record(notice));
  } catch (error) {
    deps.onError?.("record", error);
    // Sem registo não há prova: responde erro para a EasyPay reenviar.
    return reply(500, "not_recorded");
  }
  if (attemptId) {
    const id = attemptId;
    deps.afterResponse(async () => {
      try {
        await deps.settle(id, notice);
      } catch (error) {
        // A reconsulta agendada volta a tentar.
        deps.onError?.("settle", error);
      }
    });
  }
  // Identificador que não é nosso: fica registado e não faz mais nada.
  return reply(200, "received");
}

function reply(status: number, result: string): Response {
  return Response.json({ result }, { status, headers: { "Cache-Control": "no-store" } });
}
