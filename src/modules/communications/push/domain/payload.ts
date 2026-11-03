/**
 * O que vai dentro de uma notificação push e a validação das subscrições (doc. 05 §11). Puro, sem I/O.
 * A mensagem atravessa o serviço de push do browser (Google, Apple, Mozilla, Microsoft), cifrada mas fora
 * do nosso controlo: leva só título, texto curto e um caminho da app. Nada de valores, clientes, NIF ou
 * números de documento.
 */
export type PushPayload = { title: string; body: string; url: string; tag: string };

export class UnsafePushPayloadError extends Error {
  override name = "UnsafePushPayloadError";
}

export const TITLE_MAX = 60;
export const BODY_MAX = 160;
/** Um número com 6 ou mais algarismos (NIF, contas, valores, números de documento) não sai numa notificação. */
const LONG_NUMBER = /\d[\d .,]{4,}\d/;
/** Número de documento angolano, ex. «FT 2026/12». */
const DOCUMENT_NUMBER = /\b[A-Z]{2,3}\s?\d{4}\/\d+/;

/** Monta a mensagem e recusa a que possa levar dados que não devem sair. */
export function buildPayload(input: PushPayload): string {
  const { title, body, url, tag } = input;
  if (!title || title.length > TITLE_MAX || body.length > BODY_MAX) throw new UnsafePushPayloadError("Título ou texto fora dos limites.");
  if ([title, body].some((text) => LONG_NUMBER.test(text) || DOCUMENT_NUMBER.test(text))) {
    throw new UnsafePushPayloadError("A notificação não pode levar números de documentos, valores ou NIF.");
  }
  if (!isAppPath(url)) throw new UnsafePushPayloadError("O destino tem de ser um caminho da app.");
  return JSON.stringify({ title, body, url, tag });
}

/** Só caminhos da própria app (o service worker volta a verificar antes de abrir). */
export function isAppPath(url: string): boolean {
  return /^\/app(\/[\w\-/]*)?$/.test(url);
}

export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

/**
 * Serviços de push dos browsers (o endereço vem do browser, mas um pedido forjado podia apontar para um
 * servidor interno: só estes recebem pedidos do nosso servidor).
 */
const PUSH_SERVICE_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([\w-]+\.)*push\.apple\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];

/** p256dh: chave pública P-256 não comprimida (65 bytes); auth: 16 bytes. Ambas em base64url. */
const P256DH = /^[A-Za-z0-9_-]{86,88}={0,2}$/;
const AUTH = /^[A-Za-z0-9_-]{22,24}={0,2}$/;

export function parseSubscription(value: unknown): PushSubscriptionInput | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof v.endpoint === "string" ? v.endpoint : "";
  const p256dh = typeof v.keys?.p256dh === "string" ? v.keys.p256dh : "";
  const auth = typeof v.keys?.auth === "string" ? v.keys.auth : "";
  if (endpoint.length > 1000 || !isPushServiceEndpoint(endpoint) || !P256DH.test(p256dh) || !AUTH.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  return PUSH_SERVICE_HOSTS.some((host) => host.test(url.hostname));
}

/** Nome curto do dispositivo para a pessoa reconhecer («Chrome no Android»), sem guardar o user agent inteiro. */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const system = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone ou iPad" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return system ? `${browser} no ${system}` : browser;
}
