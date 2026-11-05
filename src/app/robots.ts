import type { MetadataRoute } from "next";
import { INDEXABLE_PATHS } from "../lib/seo.ts";

/**
 * Só as páginas públicas se indexam (decisão do responsável a 05/11/2026, src/lib/seo.ts). O resto fica
 * proibido: a regra mais longa ganha, por isso `Allow: /entrar` vale contra `Disallow: /`.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: [...INDEXABLE_PATHS], disallow: "/" } };
}
