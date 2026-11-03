"use client";

import { createAuthClient } from "better-auth/react";
import { organizationClient, twoFactorClient } from "better-auth/client/plugins";
import { ac, roles } from "@/modules/authorization/access";

/** Cliente do Better Auth para os formulários. A decisão de acesso é sempre do servidor. */
export const authClient = createAuthClient({
  plugins: [organizationClient({ ac, roles }), twoFactorClient()],
});
