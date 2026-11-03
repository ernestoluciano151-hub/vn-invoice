/**
 * Cloudflare Turnstile no registo, login e pedido de nova senha (docs/consolidacao/05 §2).
 * Validado sempre no servidor pelo plugin captcha do Better Auth. Desligado, os formulários não o mostram.
 */
type Env = Record<string, string | undefined>;

export type TurnstileConfig =
  | { enabled: false }
  | { enabled: true; siteKey: string; secretKey: string; allowedHostnames: string[] | undefined; testKeys: boolean };

export class TurnstileConfigError extends Error {
  override name = "TurnstileConfigError";
}

/** Chaves de teste oficiais (developers.cloudflare.com/turnstile/troubleshooting/testing). */
const TEST_KEY = /^[123]x0{20,}[A-F]{2}$/;

export function isTurnstileTestKey(key: string): boolean {
  return TEST_KEY.test(key);
}

export function loadTurnstileConfig(env: Env): TurnstileConfig {
  if (env.TURNSTILE_ENABLED !== "true") return { enabled: false };

  const siteKey = env.TURNSTILE_SITE_KEY?.trim();
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim();
  const missing = [!siteKey && "TURNSTILE_SITE_KEY", !secretKey && "TURNSTILE_SECRET_KEY"].filter(Boolean);
  if (!siteKey || !secretKey) throw new TurnstileConfigError(`Turnstile ligado mas falta ${missing.join(", ")}.`);

  const testKeys = isTurnstileTestKey(siteKey) || isTurnstileTestKey(secretKey);
  if (testKeys && env.NODE_ENV === "production") {
    throw new TurnstileConfigError("As chaves de teste do Turnstile não podem ser usadas em produção.");
  }

  // As respostas das chaves de teste não trazem o nosso domínio; com chaves reais o domínio é verificado.
  const hostnames = (env.TURNSTILE_ALLOWED_HOSTNAMES ?? hostnameOf(env.BETTER_AUTH_URL) ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);

  return {
    enabled: true,
    siteKey,
    secretKey,
    allowedHostnames: testKeys || hostnames.length === 0 ? undefined : hostnames,
    testKeys,
  };
}

function hostnameOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/** Só o que o browser precisa: a site key é pública. */
export function publicTurnstile(config: TurnstileConfig): { siteKey: string } | null {
  return config.enabled ? { siteKey: config.siteKey } : null;
}
