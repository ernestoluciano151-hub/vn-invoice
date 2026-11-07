import type { Metadata } from "next";

/** Endereço oficial do site: base dos endereços canónicos, do sitemap e das imagens de partilha. */
export const SITE_URL = "https://vninvoice.co.ao";

/**
 * Indexação (decisão do responsável a 05/11/2026, revê o D-35 só nesta parte): os motores de busca entram
 * apenas nas páginas públicas abaixo. Tudo o resto (a app, o backoffice, a API, as páginas com tokens, a
 * criação da empresa) continua de fora: `noindex` por omissão no layout e `Disallow` no robots.txt.
 * Uma página só passa a indexável estando nesta lista e usando `indexable()` nos seus metadados.
 */
export const INDEXABLE_PATHS = ["/entrar", "/registar", "/recuperar-senha", "/termos"] as const;

/** O que o browser precisa para desenhar as páginas indexáveis (estilos, scripts, ícones, manifesto). */
export const PAGE_ASSETS = [
  "/_next/static/",
  "/favicon.ico",
  "/icon.png",
  "/apple-icon.png",
  "/manifest.webmanifest",
  "/brand/",
  "/opengraph-image",
  "/sitemap.xml",
] as const;

/**
 * Páginas do sitemap: o endereço principal (apresentação, revisão da D-35 a 07/11/2026) e as páginas públicas.
 * O endereço principal não entra em INDEXABLE_PATHS: no robots.txt abre-se só ele (`/$`), nunca o que começa por `/`.
 */
export const SITEMAP_PATHS = ["/", ...INDEXABLE_PATHS] as const;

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

/**
 * Metadados completos de uma página pública: título, descrição, endereço canónico (sempre o limpo, também nas
 * variantes com query) e o que aparece ao partilhar o link. A imagem de partilha vem de `app/opengraph-image`.
 */
export function publicPage({
  path,
  title,
  description,
  hasQuery = false,
  absoluteTitle = false,
}: {
  path: (typeof SITEMAP_PATHS)[number];
  title: string;
  description: string;
  hasQuery?: boolean;
  absoluteTitle?: boolean;
}): Metadata {
  const shareTitle = absoluteTitle ? title : `${title} · VN INVOICE`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { title: shareTitle, description, url: path, siteName: "VN INVOICE", locale: "pt_AO", type: "website" },
    twitter: { card: "summary_large_image", title: shareTitle, description },
    ...indexable(hasQuery),
  };
}
