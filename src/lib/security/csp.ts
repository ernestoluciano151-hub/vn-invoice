/**
 * Content Security Policy das páginas (guia oficial do Next.js 16, «Content Security Policy», com nonce no
 * proxy). Puro, sem I/O. Os scripts só correm com o nonce do pedido; os que esses scripts carregam
 * (Turnstile, SDK do Chatwoot, widget EasyPay) passam por 'strict-dynamic'. As origens dos terceiros
 * ficam também listadas para os browsers sem CSP3.
 * Turnstile: script-src e frame-src https://challenges.cloudflare.com (developers.cloudflare.com/turnstile,
 * «Content Security Policy»). Chatwoot: o SDK vem da própria instalação e abre o widget num iframe dela.
 * Umami: o script vem de uma origem e envia para outra (`data-host-url`); nenhuma moldura.
 * Sentry: nada a acrescentar, porque o browser envia para /sentry-tunnel, na mesma origem.
 */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export type CspOptions = {
  nonce: string;
  /** Em desenvolvimento o React precisa de eval para as pilhas de erros; em produção não. */
  dev: boolean;
  /** Origem do Chatwoot, quando ligado. */
  chatwootOrigin?: string | null;
  /** Origens do widget EasyPay, quando a EasyPay não está desligada (E-10). */
  easypayOrigins?: readonly string[];
  /** Umami, quando ligado: origem do script e origem para onde envia. */
  analytics?: { scriptOrigin: string; hostOrigin: string } | null;
};

export function buildCsp({ nonce, dev, chatwootOrigin, easypayOrigins = [], analytics }: CspOptions): string {
  const third = [TURNSTILE_ORIGIN, ...(chatwootOrigin ? [chatwootOrigin] : []), ...easypayOrigins];
  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    [
      "script-src",
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...third,
      ...(analytics ? [analytics.scriptOrigin] : []),
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    // Estilos em linha: atributos style do React e o estilo que o SDK do Chatwoot injecta. Não executam código.
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "blob:", "data:"],
    ["font-src", "'self'", "data:"],
    ["connect-src", "'self'", ...(chatwootOrigin ? [chatwootOrigin] : []), ...easypayOrigins, ...(analytics ? [analytics.hostOrigin] : [])],
    ["frame-src", "'self'", ...third],
    // Service worker das notificações push (/sw.js). Sem isto valia o script-src, onde 'strict-dynamic'
    // ignora 'self' e o registo seria bloqueado.
    ["worker-src", "'self'"],
    ["manifest-src", "'self'"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
  ];
  // Em http://localhost a promoção para https partia o Chatwoot local.
  const policy = directives.map((d) => d.join(" ")).join("; ");
  return dev ? policy : `${policy}; upgrade-insecure-requests`;
}

/** Nonce novo por pedido (128 bits, base64). */
export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** Origem de um endereço, ou null se não for http(s) válido. */
export function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
  } catch {
    return null;
  }
}
