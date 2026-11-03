import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Imagem Docker mínima (Fase 8): `node .next/standalone/server.js`.
  output: "standalone",
  // Os e2e ligam um segundo servidor de desenvolvimento numa pasta própria (playwright.config.ts).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // Service worker das notificações push (guia oficial «Progressive Web Apps», «Securing your application»):
  // sem cache, para cada versão nova chegar logo, e uma CSP própria só com scripts da mesma origem.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      // Os documentos guardam uma cópia da empresa com o logótipo (até 300 KB); a importação do navegador
      // envia tudo de uma vez.
      bodySizeLimit: "4mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
