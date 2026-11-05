/**
 * Umami (estatísticas sem cookies; doc. 02). Sem I/O. Decidido pelo responsável a 05/11/2026: Umami Cloud,
 * região UE (D-05). O script vem de UMAMI_SCRIPT_URL e envia para UMAMI_HOST_URL (atributo `data-host-url`,
 * documentação oficial «Tracker configuration»); as duas origens entram na CSP só quando está ligado.
 *
 * Só nas páginas públicas (entrada, registo, recuperação, convites e termos, `isPublicPath`): os indicadores
 * da app vêm da nossa base de dados (doc. 02). Sem query nem fragmento, com «Do Not Track» respeitado e os tokens tirados
 * do caminho antes de enviar (src/components/analytics/umami.tsx).
 */
type Env = Record<string, string | undefined>;

export type UmamiConfig = {
  websiteId: string;
  scriptUrl: string;
  hostUrl: string;
  /** Endereços onde conta (`data-domains`): o backoffice fica de fora. */
  domains: string;
  scriptOrigin: string;
  hostOrigin: string;
};

export class UmamiConfigError extends Error {
  override name = "UmamiConfigError";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** null quando desligado (UMAMI_ENABLED diferente de "true"). Configuração incompleta lança. */
export function loadUmamiConfig(env: Env): UmamiConfig | null {
  if (env.UMAMI_ENABLED !== "true") return null;
  const websiteId = env.UMAMI_WEBSITE_ID?.trim() ?? "";
  if (!UUID.test(websiteId)) throw new UmamiConfigError("UMAMI_WEBSITE_ID falta ou não é um identificador válido.");
  const script = httpsUrl(env.UMAMI_SCRIPT_URL, "UMAMI_SCRIPT_URL");
  const host = httpsUrl(env.UMAMI_HOST_URL, "UMAMI_HOST_URL");
  const domains = (env.UMAMI_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (domains.length === 0 || domains.some((d) => !/^[a-z0-9.-]+$/.test(d))) {
    throw new UmamiConfigError("UMAMI_DOMAINS falta ou tem um endereço inválido.");
  }
  return {
    websiteId,
    scriptUrl: script.href,
    hostUrl: host.origin,
    domains: domains.join(","),
    scriptOrigin: script.origin,
    hostOrigin: host.origin,
  };
}

function httpsUrl(value: string | undefined, name: string): URL {
  try {
    const url = new URL(value?.trim() ?? "");
    if (url.protocol === "https:") return url;
  } catch {
    // cai no erro abaixo
  }
  throw new UmamiConfigError(`${name} falta ou não é um endereço https.`);
}

/** Desligado (null) quando a configuração falta ou é inválida, com aviso no log. */
export function safeUmamiConfig(env: Env): UmamiConfig | null {
  try {
    return loadUmamiConfig(env);
  } catch (error) {
    console.error(`[umami] ${error instanceof Error ? error.message : "configuração inválida"} As estatísticas ficam desligadas.`);
    return null;
  }
}

let cached: UmamiConfig | null | undefined;

/** A configuração do processo (CSP no proxy e páginas), lida uma vez: o aviso de configuração inválida sai uma só vez. */
export function umamiConfig(): UmamiConfig | null {
  if (cached === undefined) cached = safeUmamiConfig(process.env);
  return cached;
}

/**
 * As páginas que contam. Depois de entrar, a navegação é feita no browser (sem recarregar) e o script do
 * Umami continuaria a contar `/app` e o resto: o `data-before-send` cancela tudo o que não estiver aqui.
 */
const PUBLIC_PATHS = ["/entrar", "/registar", "/recuperar-senha", "/nova-senha", "/convite", "/termos"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
