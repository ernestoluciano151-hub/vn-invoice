import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { isTenantRole, type TenantRole } from "@/modules/authorization/domain/permissions";
import { auth } from "./auth";

/**
 * Sessão e empresa activa, sempre resolvidas no servidor (docs/consolidacao/01 §5 e §6).
 * A empresa activa vem da sessão, nunca do URL, do corpo do pedido ou de um cabeçalho do cliente.
 */
export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/entrar");
  return session;
}

export type TenantContext = {
  userId: string;
  userName: string;
  userEmail: string;
  tenantId: string;
  tenantName: string;
  role: TenantRole;
};

/** Para as páginas da área de cliente: exige sessão, empresa activa e um papel conhecido. */
export async function requireTenantContext(): Promise<TenantContext> {
  const session = await requireSession();
  const tenantId = session.session.activeOrganizationId;
  if (!tenantId) redirect("/criar-empresa");

  // O papel é lido da base de dados a cada pedido: uma mudança de papel vale de imediato.
  const member = await prisma.member.findFirst({
    where: { organizationId: tenantId, userId: session.user.id },
    select: { role: true, organization: { select: { name: true } } },
  });
  if (!member || !isTenantRole(member.role)) redirect("/criar-empresa");

  return {
    userId: session.user.id,
    userName: session.user.name,
    userEmail: session.user.email,
    tenantId,
    tenantName: member.organization.name,
    role: member.role,
  };
}
