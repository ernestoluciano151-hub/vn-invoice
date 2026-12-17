/**
 * Pedido do service worker quando o browser renova a subscrição push (evento pushsubscriptionchange; W3C Push
 * API). Puro, sem I/O. O pedido sai do próprio site, com a sessão da pessoa; outro site não o pode fazer.
 */
import { isPushServiceEndpoint, parseSubscription, type PushSubscriptionInput } from "./payload.ts";

export type ResubscribeRequest = { method: string; url: string; headers: { get(name: string): string | null } };
export type ResubscribeCheck = { ok: true } | { ok: false; status: 401 | 403 | 405 | 415; error: string };

export function checkResubscribeRequest(request: ResubscribeRequest, hasSession: boolean): ResubscribeCheck {
  if (request.method !== "POST") return { ok: false, status: 405, error: "method_not_allowed" };
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return { ok: false, status: 403, error: "cross_site" };
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return { ok: false, status: 403, error: "cross_site" };
  if (!hasSession) return { ok: false, status: 401, error: "unauthenticated" };
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return { ok: false, status: 415, error: "unsupported_media_type" };
  }
  return { ok: true };
}

/** O corpo: o endereço antigo (prova de que o dispositivo era desta pessoa) e a subscrição nova. */
export function parseResubscribeBody(value: unknown): { oldEndpoint: string; subscription: PushSubscriptionInput } | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as { oldEndpoint?: unknown; subscription?: unknown };
  const oldEndpoint = typeof v.oldEndpoint === "string" ? v.oldEndpoint : "";
  // O antigo pode já não existir no serviço de push, mas tem de ter a forma de um endereço de push.
  if (oldEndpoint.length > 1000 || !isPushServiceEndpoint(oldEndpoint)) return null;
  const subscription = parseSubscription(v.subscription);
  return subscription ? { oldEndpoint, subscription } : null;
}
