import type { Metadata } from "next";

/**
 * Indexação (decisão do responsável a 05/11/2026, revê o D-35 só nesta parte): os motores de busca entram
 * apenas nas páginas públicas abaixo. Tudo o resto (a app, o backoffice, a API, as páginas com tokens, a
 * criação da empresa) continua de fora: `noindex` por omissão no layout e `Disallow` no robots.txt.
 * Uma página só passa a indexável estando nesta lista e usando `INDEXABLE` nos seus metadados.
 */
export const INDEXABLE_PATHS = ["/entrar", "/registar", "/recuperar-senha", "/termos"] as const;

export const INDEXABLE: Pick<Metadata, "robots"> = { robots: { index: true, follow: true } };
