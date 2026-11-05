import type { Metadata } from "next";
import { SupportCenter } from "@/components/support/support-center";
import { TENANT_ROLE_LABELS } from "@/modules/authorization/domain/permissions";
import { requireTenantContext } from "@/modules/identity/session";
import { loadChatwootConfig } from "@/modules/support/config";
import { supportIdentity } from "@/modules/support/domain/identity";

export const metadata: Metadata = { title: "Ajuda e suporte" };

export default async function Page() {
  const context = await requireTenantContext();
  const config = loadChatwootConfig(process.env);
  // Ao browser só chegam o endereço, o token público do site e a identidade já assinada no servidor.
  const chat = config.enabled
    ? {
        baseUrl: config.baseUrl,
        websiteToken: config.websiteToken,
        identity: supportIdentity({ ...context, roleLabel: TENANT_ROLE_LABELS[context.role] }, config.hmacSecret),
      }
    : null;
  return <SupportCenter chat={chat} />;
}
