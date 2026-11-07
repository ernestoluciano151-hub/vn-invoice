import type { MetadataRoute } from "next";
import { SITE_URL, SITEMAP_PATHS } from "../lib/seo.ts";

/** Sitemap: só o endereço principal e as páginas públicas (src/lib/seo.ts). Sem datas: não as sabemos ao certo. */
export default function sitemap(): MetadataRoute.Sitemap {
  return SITEMAP_PATHS.map((path) => ({ url: path === "/" ? SITE_URL : `${SITE_URL}${path}` }));
}
