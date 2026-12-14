import type { AgtService } from "./types.ts";
import { REQUEST_SIGNATURE_SPECS } from "../signing/payloads.ts";

export type { AgtService };

/**
 * Configuração dos ambientes AGT. Fonte: AGT-FE-v1 (ver docs/agt/technical-analysis.md §6).
 *
 * Regras de segurança [ARQ]:
 * - `disabled` por omissão: nada sai do servidor.
 * - `mock`: cliente HTTP falso para desenvolvimento e testes.
 * - `homologation`: servidores de testes da AGT.
 * - `production`: só com AGT_ALLOW_PRODUCTION=true e NODE_ENV=production.
 */
export type AgtEnvironment = "disabled" | "mock" | "homologation" | "production";

export const AGT_HOSTS = {
  homologation: "https://sifphml.minfin.gov.ao", // [DOC]
  production: "https://sifp.minfin.gov.ao", // [DOC]
} as const;


/** Caminhos de produção [DOC]. Divergências em homologação (I-01, I-02) são sobreponíveis por variável. */
export const SERVICE_PATHS: Record<AgtService, string> = {
  registarFactura: "/sigt/fe/v1/registarFactura",
  obterEstado: "/sigt/fe/v1/obterEstado",
  consultarFactura: "/sigt/fe/v1/consultarFactura",
  listarFacturas: "/sigt/fe/v1/listarFacturas",
  solicitarSerie: "/sigt/fe/v1/solicitarSerie",
  listarSeries: "/sigt/fe/v1/listarSeries",
  validarDocumento: "/sigt/fe/v1/validarDocumento",
};

/**
 * Serviços cujo objecto da `jwsSignature` não está inequivocamente definido na
 * documentação (P-AGT-03). Em produção ficam bloqueados até esclarecimento.
 */
export const SIGNATURE_PAYLOAD_UNCONFIRMED: ReadonlySet<AgtService> = new Set(
  (Object.keys(REQUEST_SIGNATURE_SPECS) as AgtService[]).filter((s) => !REQUEST_SIGNATURE_SPECS[s].confirmed),
);

export type JwsTyp = "JWT" | "JOSE";

/**
 * Campo da página na `jwsSignature` do `listarFacturas` (I-28, por confirmar com a AGT): a tabela da v2 manda assinar
 * «requestedPage», mas o campo do pedido chama-se `page`. Por omissão `requestedPage` (decisão do responsável,
 * 14/12/2026); `none` assina só o NIF e as datas, como a v1.
 */
export type ListSignaturePageField = "requestedPage" | "page" | "none";
const LIST_SIGNATURE_PAGE_FIELDS: readonly ListSignaturePageField[] = ["requestedPage", "page", "none"];

/** [DOC] I-02: em homologação, só o `listarFacturas` tem `/ws/` no caminho («…/sigt/fe/ws/v1/listarFacturas»). */
export const HOMOLOGATION_PATHS: Partial<Record<AgtService, string>> = {
  listarFacturas: "/sigt/fe/ws/v1/listarFacturas",
};

export type AgtConfig = {
  environment: AgtEnvironment;
  baseUrl: string | null;
  paths: Record<AgtService, string>;
  schemaVersion: string;
  jwsTyp: JwsTyp;
  listSignaturePageField: ListSignaturePageField;
  timeoutMs: number;
  software: {
    productId: string;
    productVersion: string;
    softwareValidationNumber: string;
    signatureVersion: number | null;
    privateKeyPath: string | null;
  };
  /** Nunca serializado: ver `redactConfig`. */
  credentials: { username: string; password: string } | null;
};

export class AgtConfigError extends Error {
  override name = "AgtConfigError";
}

type Env = Record<string, string | undefined>;

const ENVIRONMENTS: readonly AgtEnvironment[] = ["disabled", "mock", "homologation", "production"];

export function loadAgtConfig(env: Env): AgtConfig {
  const environment = (env.AGT_ENVIRONMENT || "disabled") as AgtEnvironment;
  if (!ENVIRONMENTS.includes(environment)) {
    throw new AgtConfigError(`AGT_ENVIRONMENT inválido: ${environment}`);
  }

  if (environment === "production") {
    if (env.AGT_ALLOW_PRODUCTION !== "true" || env.NODE_ENV !== "production") {
      throw new AgtConfigError(
        "O ambiente de produção AGT exige AGT_ALLOW_PRODUCTION=true e NODE_ENV=production.",
      );
    }
  }

  let baseUrl: string | null = null;
  if (environment === "homologation" || environment === "production") {
    baseUrl = env.AGT_BASE_URL || AGT_HOSTS[environment];
    const url = new URL(baseUrl);
    if (url.protocol !== "https:") throw new AgtConfigError("AGT_BASE_URL tem de usar HTTPS.");
    // Impede apontar um ambiente de testes para o servidor de produção.
    if (environment !== "production" && url.origin === AGT_HOSTS.production) {
      throw new AgtConfigError("O servidor de produção da AGT só pode ser usado com AGT_ENVIRONMENT=production.");
    }
  }

  const paths = { ...SERVICE_PATHS, ...(environment === "homologation" ? HOMOLOGATION_PATHS : {}) };
  for (const service of Object.keys(paths) as AgtService[]) {
    const override = env[`AGT_PATH_${service.toUpperCase()}`];
    if (override) {
      if (!override.startsWith("/")) throw new AgtConfigError(`Caminho inválido para ${service}.`);
      paths[service] = override;
    }
  }

  const jwsTyp = (env.AGT_JWS_TYP || "JWT") as JwsTyp;
  if (jwsTyp !== "JWT" && jwsTyp !== "JOSE") throw new AgtConfigError("AGT_JWS_TYP tem de ser JWT ou JOSE.");

  const listSignaturePageField = (env.AGT_LIST_SIGNATURE_PAGE_FIELD || "requestedPage") as ListSignaturePageField;
  if (!LIST_SIGNATURE_PAGE_FIELDS.includes(listSignaturePageField)) {
    throw new AgtConfigError("AGT_LIST_SIGNATURE_PAGE_FIELD tem de ser requestedPage, page ou none.");
  }

  const needsRemote = environment === "homologation" || environment === "production";
  const credentials =
    env.AGT_USERNAME && env.AGT_PASSWORD ? { username: env.AGT_USERNAME, password: env.AGT_PASSWORD } : null;
  if (needsRemote && !credentials) throw new AgtConfigError("AGT_USERNAME e AGT_PASSWORD são obrigatórios.");

  const software = {
    productId: env.AGT_PRODUCT_ID || "VN INVOICE",
    productVersion: env.AGT_PRODUCT_VERSION || "0.0.0-dev",
    softwareValidationNumber: env.AGT_SOFTWARE_VALIDATION_NUMBER || "",
    signatureVersion: env.AGT_SIGNATURE_VERSION ? Number(env.AGT_SIGNATURE_VERSION) : null,
    privateKeyPath: env.AGT_SOFTWARE_PRIVATE_KEY_PATH || null,
  };
  if (needsRemote && (!software.softwareValidationNumber || !software.privateKeyPath)) {
    throw new AgtConfigError(
      "AGT_SOFTWARE_VALIDATION_NUMBER e AGT_SOFTWARE_PRIVATE_KEY_PATH são obrigatórios fora de mock/disabled.",
    );
  }
  // [DOC] signatureVersion é obrigatório em softwareInfoDetail (Registar Factura).
  if (software.signatureVersion !== null && !(Number.isInteger(software.signatureVersion) && software.signatureVersion >= 1)) {
    throw new AgtConfigError("AGT_SIGNATURE_VERSION tem de ser um inteiro ≥ 1.");
  }
  if (needsRemote && software.signatureVersion === null) {
    throw new AgtConfigError("AGT_SIGNATURE_VERSION é obrigatório fora de mock/disabled.");
  }

  return {
    environment,
    baseUrl,
    paths,
    schemaVersion: env.AGT_SCHEMA_VERSION || "2.0",
    jwsTyp,
    listSignaturePageField,
    timeoutMs: Number(env.AGT_TIMEOUT_MS || 30000),
    software,
    credentials,
  };
}

/** Verifica se um serviço pode ser chamado no ambiente configurado. */
export function assertServiceAllowed(config: AgtConfig, service: AgtService): void {
  if (config.environment === "disabled") {
    throw new AgtConfigError("Integração AGT desactivada (AGT_ENVIRONMENT=disabled).");
  }
  if (config.environment === "production" && SIGNATURE_PAYLOAD_UNCONFIRMED.has(service)) {
    throw new AgtConfigError(
      `O serviço ${service} está bloqueado em produção até a AGT confirmar o payload da jwsSignature (P-AGT-03).`,
    );
  }
}

/** Versão segura para logs/diagnóstico: sem credenciais nem caminhos de chaves. */
export function redactConfig(config: AgtConfig) {
  return {
    ...config,
    credentials: config.credentials ? { username: "[REDACTED]", password: "[REDACTED]" } : null,
    software: { ...config.software, privateKeyPath: config.software.privateKeyPath ? "[REDACTED]" : null },
  };
}
