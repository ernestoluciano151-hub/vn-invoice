/**
 * Configuração da EasyPay (Banco BCS, plataforma AppyPay Payment Gateway v2.0).
 * Fonte: appypay.stoplight.io, lida a 01/11/2026. Ver docs/consolidacao/05-servicos-externos.md §9.
 *
 * Regras de segurança:
 * - `disabled` por omissão: nada sai do servidor e a app mostra «pagamento indisponível».
 * - `test`: ambiente de teste da AppyPay. Nunca pode apontar para o servidor de produção.
 * - `production`: só com EASYPAY_ALLOW_PRODUCTION=true e NODE_ENV=production.
 * - Variáveis em falta não dão erro: deixam os pagamentos indisponíveis e aparecem em `missing`.
 *   Valores inválidos ou perigosos dão erro.
 * - Nenhuma destas variáveis usa o prefixo NEXT_PUBLIC_: as chaves do widget chegam à página
 *   pela rota protegida, nunca pelo bundle.
 */
export type EasyPayEnvironment = "disabled" | "test" | "production";

export const EASYPAY_API_HOSTS = {
  test: "https://gwy-api-tst.appypay.co.ao", // [DOC]
  production: "https://gwy-api.appypay.co.ao", // [DOC]
} as const;

export const EASYPAY_API_VERSION = "v2.0"; // [DOC]
export const EASYPAY_WIDGET_SCRIPT_URL = "https://widget.appypay.co.ao/main.js"; // [DOC]

export type EasyPayConfig = {
  environment: EasyPayEnvironment;
  /** Base da API já com a versão, ex.: https://gwy-api-tst.appypay.co.ao/v2.0 */
  apiBaseUrl: string | null;
  /** Endpoint OAuth2 (Azure AD B2C). Não está fixo no código: vem da conta (operação «Get Token»). */
  tokenUrl: string | null;
  tokenScope: string | null;
  /** Chave do método de referência criada no portal, ex.: REF_xxxx [DOC]. */
  refPaymentMethod: string | null;
  merchantName: string | null;
  widget: {
    scriptUrl: string;
    /** Origens extra que o widget carrega (E-10), para a CSP da página de pagamento. */
    cspExtraOrigins: string[];
    redirectUri: string | null;
  };
  /** Nunca serializado: ver `redactEasyPayConfig`. */
  secrets: {
    clientId: string | null;
    clientSecret: string | null;
    widgetApiKey: string | null;
    widgetClientId: string | null;
    webhookSecret: string | null;
  };
  /** Nomes das variáveis obrigatórias em falta. Vazio = pronto a usar. */
  missing: string[];
};

export class EasyPayConfigError extends Error {
  override name = "EasyPayConfigError";
}

type Env = Record<string, string | undefined>;

const ENVIRONMENTS: readonly EasyPayEnvironment[] = ["disabled", "test", "production"];

const REQUIRED = [
  "EASYPAY_TOKEN_URL",
  "EASYPAY_CLIENT_ID",
  "EASYPAY_CLIENT_SECRET",
  "EASYPAY_REF_METHOD",
  "EASYPAY_MERCHANT_NAME",
  "EASYPAY_WIDGET_API_KEY",
  "EASYPAY_WIDGET_CLIENT_ID",
] as const;

export function loadEasyPayConfig(env: Env): EasyPayConfig {
  const value = (name: string) => env[name]?.trim() || null;

  const environment = (value("EASYPAY_ENVIRONMENT") || "disabled") as EasyPayEnvironment;
  if (!ENVIRONMENTS.includes(environment)) {
    throw new EasyPayConfigError(`EASYPAY_ENVIRONMENT inválido: ${environment}`);
  }

  if (environment === "production" && (env.EASYPAY_ALLOW_PRODUCTION !== "true" || env.NODE_ENV !== "production")) {
    throw new EasyPayConfigError(
      "O ambiente de produção da EasyPay exige EASYPAY_ALLOW_PRODUCTION=true e NODE_ENV=production.",
    );
  }

  let apiBaseUrl: string | null = null;
  if (environment !== "disabled") {
    const host = value("EASYPAY_API_URL") || EASYPAY_API_HOSTS[environment];
    const url = httpsUrl(host, "EASYPAY_API_URL");
    // Impede que o ambiente de teste aponte para o servidor de produção.
    if (environment !== "production" && url.origin === EASYPAY_API_HOSTS.production) {
      throw new EasyPayConfigError("O servidor de produção da EasyPay só pode ser usado com EASYPAY_ENVIRONMENT=production.");
    }
    apiBaseUrl = `${url.origin}/${EASYPAY_API_VERSION}`;
  }

  const tokenUrl = value("EASYPAY_TOKEN_URL");
  if (tokenUrl) httpsUrl(tokenUrl, "EASYPAY_TOKEN_URL");

  const redirectUri = value("EASYPAY_WIDGET_REDIRECT_URI");
  if (redirectUri) httpsUrl(redirectUri, "EASYPAY_WIDGET_REDIRECT_URI");

  const refPaymentMethod = value("EASYPAY_REF_METHOD");
  if (refPaymentMethod && !/^REF_[A-Za-z0-9_-]+$/.test(refPaymentMethod)) {
    throw new EasyPayConfigError("EASYPAY_REF_METHOD tem de ter a forma REF_<chave>.");
  }

  const cspExtraOrigins = (value("EASYPAY_WIDGET_CSP_EXTRA") || "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((origin) => httpsUrl(origin, "EASYPAY_WIDGET_CSP_EXTRA").origin);

  const missing = environment === "disabled" ? [] : REQUIRED.filter((name) => !value(name));

  return {
    environment,
    apiBaseUrl,
    tokenUrl,
    tokenScope: value("EASYPAY_TOKEN_SCOPE"),
    refPaymentMethod,
    merchantName: value("EASYPAY_MERCHANT_NAME"),
    widget: { scriptUrl: EASYPAY_WIDGET_SCRIPT_URL, cspExtraOrigins, redirectUri },
    secrets: {
      clientId: value("EASYPAY_CLIENT_ID"),
      clientSecret: value("EASYPAY_CLIENT_SECRET"),
      widgetApiKey: value("EASYPAY_WIDGET_API_KEY"),
      widgetClientId: value("EASYPAY_WIDGET_CLIENT_ID"),
      webhookSecret: value("EASYPAY_WEBHOOK_SECRET"),
    },
    missing,
  };
}

export function isEasyPayAvailable(config: EasyPayConfig): boolean {
  return config.environment !== "disabled" && config.missing.length === 0;
}

/** Estado seguro para o backoffice: só nomes de variáveis, nunca valores. */
export function easyPayStatus(config: EasyPayConfig) {
  return {
    environment: config.environment,
    available: isEasyPayAvailable(config),
    missing: config.missing,
    webhookSecretConfigured: config.secrets.webhookSecret !== null,
  };
}

/** Versão segura para logs e diagnóstico. */
export function redactEasyPayConfig(config: EasyPayConfig) {
  const hide = (secret: string | null) => (secret ? "[REDACTED]" : null);
  return {
    ...config,
    secrets: {
      clientId: hide(config.secrets.clientId),
      clientSecret: hide(config.secrets.clientSecret),
      widgetApiKey: hide(config.secrets.widgetApiKey),
      widgetClientId: hide(config.secrets.widgetClientId),
      webhookSecret: hide(config.secrets.webhookSecret),
    },
  };
}

function httpsUrl(raw: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EasyPayConfigError(`${name} não é um endereço válido.`);
  }
  if (url.protocol !== "https:") throw new EasyPayConfigError(`${name} tem de usar HTTPS.`);
  return url;
}
