"use client";

import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

/**
 * Cliente do Better Auth da equipa (backoffice). Fala só com `/api/platform-auth` do próprio endereço do
 * backoffice. A decisão de acesso é sempre do servidor (guards.ts).
 */
export const platformAuthClient = createAuthClient({
  // Sempre a origem da própria página (o endereço do backoffice), nunca o endereço da área de cliente que
  // possa estar no ambiente. No servidor o cliente não faz pedidos; a origem lá é indiferente.
  baseURL: typeof window === "undefined" ? "http://localhost" : window.location.origin,
  basePath: "/api/platform-auth",
  plugins: [twoFactorClient()],
});
