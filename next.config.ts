import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Imagem Docker mínima (Fase 8): `node .next/standalone/server.js`.
  output: "standalone",
  poweredByHeader: false,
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
