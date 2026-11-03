/**
 * Chatwoot no suporte (docs/consolidacao/05 §3). O widget só carrega com CHATWOOT_ENABLED=true e a
 * configuração completa. O token do site é público; a chave HMAC da verificação de identidade fica no
 * servidor e nunca chega ao browser.
 */
type Env = Record<string, string | undefined>;

export type ChatwootConfig =
  | { enabled: false }
  | { enabled: true; baseUrl: string; websiteToken: string; hmacSecret: string };

export class ChatwootConfigError extends Error {
  override name = "ChatwootConfigError";
}

export function loadChatwootConfig(env: Env): ChatwootConfig {
  if (env.CHATWOOT_ENABLED !== "true") return { enabled: false };

  const baseUrl = env.CHATWOOT_BASE_URL?.trim().replace(/\/+$/, "");
  const websiteToken = env.CHATWOOT_WEBSITE_TOKEN?.trim();
  const hmacSecret = env.CHATWOOT_HMAC_SECRET?.trim();
  const missing = [
    !baseUrl && "CHATWOOT_BASE_URL",
    !websiteToken && "CHATWOOT_WEBSITE_TOKEN",
    !hmacSecret && "CHATWOOT_HMAC_SECRET",
  ].filter(Boolean);
  if (!baseUrl || !websiteToken || !hmacSecret) {
    throw new ChatwootConfigError(`Chatwoot ligado mas falta ${missing.join(", ")}.`);
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ChatwootConfigError("CHATWOOT_BASE_URL não é um endereço válido.");
  }
  // Em produção o widget só vem por HTTPS; http fica para o Chatwoot local.
  if (url.protocol !== "https:" && env.NODE_ENV === "production") {
    throw new ChatwootConfigError("Em produção o CHATWOOT_BASE_URL tem de usar https.");
  }

  return { enabled: true, baseUrl: url.origin, websiteToken, hmacSecret };
}
