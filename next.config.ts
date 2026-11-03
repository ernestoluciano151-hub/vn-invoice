import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Imagem Docker mínima (Fase 8): `node .next/standalone/server.js`.
  output: "standalone",
  // Os e2e ligam um segundo servidor de desenvolvimento numa pasta própria (playwright.config.ts).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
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
