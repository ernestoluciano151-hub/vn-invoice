/**
 * Opções do Sentry (Fase 8, doc. 02 e doc. 05). Sem I/O: recebe o ambiente e devolve as opções do
 * `Sentry.init`, ou null quando está desligado. Guia oficial «Manual Setup» do @sentry/nextjs e a referência
 * das opções (`dataCollection`, `beforeSend`, `beforeBreadcrumb`), lidos a 05/11/2026 para a versão 11.
 *
 * Servidor: liga só com SENTRY_ENABLED=true e SENTRY_DSN (lidos no arranque, como os outros interruptores).
 * Browser: liga quando a imagem foi construída com NEXT_PUBLIC_SENTRY_DSN; os eventos vão para
 * /sentry-tunnel, no nosso servidor, que só os reencaminha se o servidor tiver o Sentry ligado com o mesmo
 * DSN. Assim o interruptor do servidor desliga os dois, o IP do visitante não chega ao Sentry e a CSP não
 * precisa de mais nenhuma origem.
 */
import type { Breadcrumb, ErrorEvent, NodeOptions } from "@sentry/nextjs";
import { scrubBreadcrumb, scrubEvent } from "./domain/scrub.ts";

type Env = Record<string, string | undefined>;

type DataCollection = NonNullable<NodeOptions["dataCollection"]>;

/** Nada recolhido automaticamente: o SDK por omissão (v11) envia utilizador, IP, cabeçalhos, corpos e query. */
export const DATA_COLLECTION: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

export const TUNNEL_ROUTE = "/sentry-tunnel";

export type SentryCommonOptions = {
  dsn: string;
  environment: string;
  release?: string;
  dataCollection: DataCollection;
  /** Só erros: sem rastreio de desempenho, sem logs, sem replays (menos dados e menos quota). */
  enableLogs: false;
  sendClientReports: false;
  maxBreadcrumbs: number;
  beforeSend: (event: ErrorEvent) => ErrorEvent;
  beforeBreadcrumb: (breadcrumb: Breadcrumb) => Breadcrumb | null;
};

function common(dsn: string, env: Env, release: string | undefined): SentryCommonOptions {
  return {
    dsn,
    environment: env.SENTRY_ENVIRONMENT?.trim() || "production",
    ...(release ? { release } : {}),
    dataCollection: DATA_COLLECTION,
    enableLogs: false,
    sendClientReports: false,
    maxBreadcrumbs: 30,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  };
}

/** Opções do servidor (Node), ou null se desligado. Um DSN inválido desliga e diz porquê, sem o mostrar. */
export function serverSentryOptions(env: Env): SentryCommonOptions | null {
  if (env.SENTRY_ENABLED !== "true") return null;
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn || !isDsn(dsn)) {
    console.error("[sentry] SENTRY_ENABLED=true mas SENTRY_DSN falta ou não é válido; o Sentry fica desligado.");
    return null;
  }
  return common(dsn, env, env.APP_VERSION?.trim() || undefined);
}

/** Opções do browser, ou null sem DSN na construção da imagem. */
export function clientSentryOptions(env: Env): (SentryCommonOptions & { tunnel: string }) | null {
  const dsn = env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn || !isDsn(dsn)) return null;
  return { ...common(dsn, env, undefined), tunnel: TUNNEL_ROUTE };
}

function isDsn(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username.length > 0 && /^\/\d+$/.test(url.pathname);
  } catch {
    return false;
  }
}
