import type { MetadataRoute } from "next";
import { INDEXABLE_PATHS, PAGE_ASSETS, SITE_URL } from "../lib/seo.ts";

/**
 * Só as páginas públicas se indexam (decisão do responsável a 05/11/2026, src/lib/seo.ts), com o que precisam
 * para se desenharem, e o endereço principal (`/$`, só ele), que é a apresentação (revisão da D-35 a
 * 07/11/2026). O resto fica proibido: a regra mais longa ganha, por isso `Allow: /entrar` vale contra `Disallow: /`.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/$", ...INDEXABLE_PATHS, ...PAGE_ASSETS], disallow: "/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
