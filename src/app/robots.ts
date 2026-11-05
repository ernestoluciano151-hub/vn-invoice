import type { MetadataRoute } from "next";

/**
 * Sem indexação até a homologação e a certificação da AGT (decisão do responsável a 05/11/2026): nenhum
 * motor de busca entra no site. O Caddy acrescenta `X-Robots-Tag: noindex, nofollow` em todas as respostas.
 * Abrir só com a certificação real em mãos, por decisão escrita.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
