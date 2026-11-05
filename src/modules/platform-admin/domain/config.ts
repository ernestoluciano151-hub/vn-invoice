/**
 * Endereço e segredo do backoffice (doc. 03 §1). Puro: recebe o ambiente e devolve a configuração.
 *
 * - `PLATFORM_AUTH_URL`: endereço do backoffice (ex.: https://admin.vninvoice.co.ao). Em desenvolvimento,
 *   sem a variável, é o do `BETTER_AUTH_URL` com «admin.» à frente (http://admin.localhost:3000). Em produção,
 *   sem a variável, o backoffice fica desligado (404 em todo o lado).
 * - `PLATFORM_AUTH_SECRET`: segredo próprio da autenticação da equipa. Em produção é obrigatório e diferente
 *   do dos clientes; em desenvolvimento, sem ele, deriva-se do `BETTER_AUTH_SECRET` (HKDF), nunca é o mesmo.
 */
import { hkdfSync } from "node:crypto";

type Env = Record<string, string | undefined>;

export type PlatformConfig =
  | { enabled: false }
  | { enabled: true; url: string; origin: string; host: string; secret: string; secureCookies: boolean };

export class PlatformConfigError extends Error {
  override name = "PlatformConfigError";
}

const MIN_SECRET = 32;

export function loadPlatformConfig(env: Env): PlatformConfig {
  const production = env.NODE_ENV === "production";
  const raw = env.PLATFORM_AUTH_URL?.trim() || (production ? "" : derivedUrl(env.BETTER_AUTH_URL));
  if (!raw) return { enabled: false };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PlatformConfigError("PLATFORM_AUTH_URL não é um endereço válido.");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal(url.hostname))) {
    throw new PlatformConfigError("PLATFORM_AUTH_URL tem de usar https (http só em endereços locais).");
  }
  if (url.pathname !== "/" || url.search || url.hash) throw new PlatformConfigError("PLATFORM_AUTH_URL é só a origem, sem caminho.");
  const customerHost = hostOf(env.BETTER_AUTH_URL);
  if (customerHost && customerHost === url.host) {
    throw new PlatformConfigError("O backoffice tem de ter um endereço diferente da área de cliente.");
  }

  const explicit = env.PLATFORM_AUTH_SECRET?.trim();
  let secret: string;
  if (explicit) {
    if (explicit.length < MIN_SECRET) throw new PlatformConfigError(`PLATFORM_AUTH_SECRET tem de ter pelo menos ${MIN_SECRET} caracteres.`);
    if (explicit === env.BETTER_AUTH_SECRET?.trim()) throw new PlatformConfigError("PLATFORM_AUTH_SECRET não pode ser igual ao BETTER_AUTH_SECRET.");
    secret = explicit;
  } else {
    if (production) throw new PlatformConfigError("Falta PLATFORM_AUTH_SECRET (obrigatório em produção).");
    const base = env.BETTER_AUTH_SECRET?.trim();
    if (!base) throw new PlatformConfigError("Falta BETTER_AUTH_SECRET para derivar o segredo do backoffice.");
    secret = Buffer.from(hkdfSync("sha256", base, "vn-invoice", "platform-auth/v1", 32)).toString("base64url");
  }

  return { enabled: true, url: url.origin, origin: url.origin, host: url.host, secret, secureCookies: url.protocol === "https:" };
}

/** O pedido chegou pelo endereço do backoffice? (cabeçalho Host, sem distinguir maiúsculas). */
export function isPlatformHost(config: PlatformConfig, host: string | null | undefined): boolean {
  return config.enabled && Boolean(host) && host!.toLowerCase() === config.host.toLowerCase();
}

function derivedUrl(customerUrl: string | undefined): string {
  if (!customerUrl) return "";
  try {
    const url = new URL(customerUrl);
    if (!isLocal(url.hostname)) return "";
    const hostname = url.hostname === "127.0.0.1" ? "localhost" : url.hostname;
    return `${url.protocol}//admin.${hostname}${url.port ? `:${url.port}` : ""}`;
  } catch {
    return "";
  }
}

function hostOf(value: string | undefined): string | null {
  try {
    return value ? new URL(value).host : null;
  } catch {
    return null;
  }
}

function isLocal(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
}
