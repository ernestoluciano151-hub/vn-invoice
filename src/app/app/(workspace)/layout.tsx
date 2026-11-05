import { redirect } from "next/navigation";
import { requestEntitlements } from "@/lib/server/subscriptions";
import { PAUSED_PAGE } from "@/lib/server/tenant-action";
import { requireTenantContext } from "@/modules/identity/session";

/**
 * Páginas da empresa (documentos, clientes, artigos, pagamentos, relatórios, configurações, ajuda). Com a
 * conta pausada (D-20) levam todas à página da conta pausada, com o estado e o caminho para pagar. A recusa
 * a sério está nas acções do servidor (`tenantAction`); isto só evita mostrar ecrãs que não carregam nada.
 */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { tenantId } = await requireTenantContext();
  if (!(await requestEntitlements(tenantId)).access.operate) redirect(PAUSED_PAGE);
  return children;
}
