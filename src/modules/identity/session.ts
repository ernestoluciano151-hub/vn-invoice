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

export type CurrentSession = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/**
 * Sessão sem empresa activa (ou com uma de que já não é membro) mas com empresa: repõe a primeira de que é
 * membro. Acontece quando o Better Auth limpa a empresa activa depois de um pedido para uma empresa alheia
 * (recusado) e quando a pessoa é retirada da equipa da empresa que tinha activa.
 */
export async function restoreActiveTenant(session: CurrentSession): Promise<string | null> {
  const active = session.session.activeOrganizationId;
  const memberships = await prisma.member.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
    select: { organizationId: true },
  });
  if (active && memberships.some((m) => m.organizationId === active)) return active;
  const next = memberships[0]?.organizationId ?? null;
  if (next !== active) {
    await prisma.session.update({ where: { id: session.session.id }, data: { activeOrganizationId: next } });
  }
  return next;
}

/** Para as páginas da área de cliente: exige sessão, empresa activa e um papel conhecido. */
export async function requireTenantContext(): Promise<TenantContext> {
  const session = await requireSession();
  const tenantId = await restoreActiveTenant(session);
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
