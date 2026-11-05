/**
 * Limpeza dos eventos enviados ao Sentry (Fase 8, doc. 02: «sem email, NIF, conteúdo fiscal, tokens ou
 * senhas»). Puro, sem I/O. Corre no `beforeSend` e no `beforeBreadcrumb` do servidor e do browser, depois de
 * o SDK já não recolher nada por si (`dataCollection`, em ../sentry-options.ts). É a segunda barreira:
 * o que o SDK deixar passar, ou o que vier numa mensagem de erro, sai daqui.
 *
 * Fica: o tipo do erro, a pilha (sem variáveis locais), o método e o caminho do pedido (sem query, com os
 * tokens tirados), o ambiente e a versão. Sai: utilizador, cabeçalhos, cookies, corpos, query, `extra`,
 * contextos desconhecidos, migalhas da consola e de cliques.
 */
import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

const MAX_TEXT = 500;

/** Contextos que só descrevem o ambiente (sistema, runtime, browser, rastreio). Os outros saem. */
const SAFE_CONTEXTS = new Set(["os", "runtime", "browser", "device", "trace", "app", "culture", "react"]);

/** Campos das migalhas que ficam (com os URLs limpos). Corpos, cabeçalhos e argumentos saem. */
const SAFE_BREADCRUMB_DATA = new Set(["method", "status_code", "url", "from", "to"]);
const URL_KEYS = new Set(["url", "from", "to"]);

const REDACTIONS: [RegExp, string][] = [
  // JWT antes dos outros, para não ficar meio cortado.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]"],
  // URLs dentro do texto: sem query nem fragmento.
  [/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, "$1"],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  // IBAN (AO06 0000 0000 ...), com ou sem espaços.
  [/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b/g, "[iban]"],
  // NIF de pessoa singular com o número do BI (9 dígitos, 2 letras, 3 dígitos).
  [/\b\d{9}[A-Z]{2}\d{3}\b/gi, "[nif]"],
  // Telefones de Angola (+244 9xx xxx xxx).
  [/(?:\+|00)?244[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, "[telefone]"],
  [/\b9\d{2}[\s-]\d{3}[\s-]\d{3}\b/g, "[telefone]"],
  // NIF de empresa, contas e outros números longos (9 ou mais dígitos seguidos).
  [/\b\d{9,}\b/g, "[número]"],
  // Chaves e tokens: 32 ou mais letras e dígitos seguidos, com pelo menos um dígito. Os UUID ficam (têm
  // hífenes) e os caminhos também (a barra corta a sequência).
  [/(?=[A-Za-z0-9+_=]*\d)(?=[A-Za-z0-9+_=]*[A-Za-z])[A-Za-z0-9+_=]{32,}/g, "[token]"],
];

/** Tira dados pessoais e segredos de um texto livre (mensagem de erro, migalha). */
export function redactText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement);
  return out.length > MAX_TEXT ? `${out.slice(0, MAX_TEXT)}…` : out;
}

/** Caminhos com um token no próprio caminho (Better Auth e convites). */
const TOKEN_PATHS = [/(\/reset-password\/)[^/?#]+/g, /(\/verify-email\/)[^/?#]+/g, /(\/convite\/)[^/?#]+/g];

/** URL sem query, sem fragmento, sem credenciais e sem tokens no caminho. Aceita absoluto ou relativo. */
export function scrubUrl(url: string): string {
  let out = url.split(/[?#]/, 1)[0] ?? "";
  out = out.replace(/^(https?:\/\/)[^/@]*@/i, "$1");
  for (const pattern of TOKEN_PATHS) out = out.replace(pattern, "$1[token]");
  // Segmentos longos que parecem tokens (os UUID ficam: servem para encontrar o registo).
  out = out.replace(/\/(?![0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/|$))[A-Za-z0-9_-]{20,}(?=\/|$)/gi, "/[token]");
  return redactText(out);
}

/** Uma migalha limpa, ou null para a deitar fora. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  const category = breadcrumb.category ?? "";
  // A consola pode ter qualquer coisa; os cliques e as teclas trazem texto e selectores do ecrã.
  if (category === "console" || category.startsWith("ui.")) return null;

  const clean: Breadcrumb = { ...breadcrumb };
  if (typeof clean.message === "string") clean.message = redactText(clean.message);
  if (clean.data) {
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(clean.data)) {
      if (!SAFE_BREADCRUMB_DATA.has(key)) continue;
      data[key] = typeof value === "string" ? (URL_KEYS.has(key) ? scrubUrl(value) : redactText(value)) : value;
    }
    clean.data = data;
  }
  return clean;
}

/** O evento limpo. Nunca devolve null: um erro deve chegar, só sem os dados. */
export function scrubEvent<E extends ErrorEvent>(event: E): E {
  const clean: E = { ...event };

  delete clean.user;
  delete clean.extra;

  if (clean.request) {
    clean.request = {
      ...(clean.request.method ? { method: clean.request.method } : {}),
      ...(clean.request.url ? { url: scrubUrl(clean.request.url) } : {}),
    };
  }

  if (clean.contexts) {
    clean.contexts = Object.fromEntries(Object.entries(clean.contexts).filter(([name]) => SAFE_CONTEXTS.has(name)));
  }

  if (clean.tags) {
    clean.tags = Object.fromEntries(
      Object.entries(clean.tags).map(([key, value]) => [key, typeof value === "string" ? redactText(value) : value]),
    );
  }

  if (typeof clean.transaction === "string") clean.transaction = scrubUrl(clean.transaction);
  if (typeof clean.message === "string") clean.message = redactText(clean.message);
  if (clean.logentry) {
    clean.logentry = { ...(clean.logentry.message ? { message: redactText(clean.logentry.message) } : {}) };
  }

  if (clean.exception?.values) {
    clean.exception = {
      ...clean.exception,
      values: clean.exception.values.map((exception) => {
        // Os erros do Prisma repetem a chamada com os argumentos (nomes, NIF, valores): fica só o tipo.
        const prisma = exception.type?.startsWith("PrismaClient") ?? false;
        const value = exception.value === undefined ? undefined : prisma ? "[detalhe omitido]" : redactText(exception.value);
        const frames = exception.stacktrace?.frames?.map((frame) => {
          const rest = { ...frame };
          delete rest.vars;
          return rest;
        });
        return {
          ...exception,
          ...(value === undefined ? {} : { value }),
          ...(exception.stacktrace ? { stacktrace: { ...exception.stacktrace, ...(frames ? { frames } : {}) } } : {}),
        };
      }),
    };
  }

  if (clean.breadcrumbs) {
    clean.breadcrumbs = clean.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null);
  }

  return clean;
}
