/**
 * Protecção da rota que entrega à página de pagamento a configuração do widget EasyPay.
 * As chaves do widget não dão acesso à API (E-08, confirmado pelo responsável), mas mesmo assim
 * só saem para um utilizador autenticado, no mesmo site, por POST e sem cache.
 */
export type RequestSession = { userId: string; tenantId: string } | null;

export type GuardRequest = {
  method: string;
  url: string;
  headers: { get(name: string): string | null };
};

export type GuardResult = { ok: true } | { ok: false; status: 401 | 403 | 405 | 415; error: string };

export function checkWidgetConfigRequest(request: GuardRequest, session: RequestSession): GuardResult {
  if (request.method !== "POST") return { ok: false, status: 405, error: "method_not_allowed" };

  // Pedidos de outros sites são recusados antes de tudo, autenticados ou não.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return { ok: false, status: 403, error: "cross_site" };
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return { ok: false, status: 403, error: "cross_site" };

  if (!session) return { ok: false, status: 401, error: "unauthenticated" };

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return { ok: false, status: 415, error: "unsupported_media_type" };
  }
  return { ok: true };
}

/** Cabeçalhos de todas as respostas da rota: nada fica em cache nem é interpretado de outra forma. */
export const PROTECTED_RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
} as const;
