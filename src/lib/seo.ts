import type { Metadata } from "next";

/**
 * Indexação (decisão do responsável a 05/11/2026, revê o D-35 só nesta parte): os motores de busca entram
 * apenas nas páginas públicas abaixo. Tudo o resto (a app, o backoffice, a API, as páginas com tokens, a
 * criação da empresa) continua de fora: `noindex` por omissão no layout e `Disallow` no robots.txt.
 * Uma página só passa a indexável estando nesta lista e usando `indexable()` nos seus metadados.
 */
export const INDEXABLE_PATHS = ["/entrar", "/registar", "/recuperar-senha", "/termos"] as const;

/** O que o browser precisa para desenhar as páginas indexáveis (estilos, scripts, ícones, manifesto). */
export const PAGE_ASSETS = ["/_next/static/", "/favicon.ico", "/icon.png", "/apple-icon.png", "/manifest.webmanifest", "/brand/"] as const;

/** O caminho é um dos indicados ou está dentro de um deles. */
export function matchesPath(paths: readonly string[], pathname: string): boolean {
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Metadados de uma página indexável. Com query (por exemplo `?voltar=/app/...`), a variante fica `noindex`:
 * só o endereço limpo entra nos resultados, sem caminhos internos.
 */
export function indexable(hasQuery = false): Pick<Metadata, "robots"> {
  return hasQuery ? {} : { robots: { index: true, follow: true } };
}
