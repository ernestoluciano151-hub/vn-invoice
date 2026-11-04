import { prisma } from "@/lib/server/prisma";
import { entitlementsFor } from "@/lib/server/subscriptions";
import { tenantDb } from "@/lib/server/tenant-db";
import { NOT_ALLOWED, can, isTenantRole, type Action, type Resource, type TenantRole } from "@/modules/authorization/domain/permissions";
import { getSession, restoreActiveTenant } from "@/modules/identity/session";
import { closedReason, type Entitlements } from "@/modules/subscriptions/domain/entitlements";

/** Resultado das acções do servidor chamadas pela interface: nunca lança para o cliente. */
export type ActionResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string; paused?: true };

export const ok = <T,>(value: T): ActionResult<T> => ({ ok: true, value });
export const failure = (error: string): ActionResult<never> => ({ ok: false, error });

export type TenantActionContext = {
  userId: string;
  userName: string;
  tenantId: string;
  role: TenantRole;
  db: ReturnType<typeof tenantDb>;
  /** Estado da subscrição lido neste pedido (quota, limites). */
  entitlements: Entitlements;
  /** Verifica outra permissão dentro da mesma acção (ex.: emitir além de criar). */
  can: <R extends Resource>(resource: R, action: Action<R>) => boolean;
};

/** Página que a conta pausada mostra no lugar de qualquer serviço da empresa (D-20). */
export const PAUSED_PAGE = "/app/pausada";

export const NO_SESSION = "A sua sessão terminou. Entre de novo para continuar.";
export { NOT_ALLOWED };

/**
 * Guarda das acções do servidor da área de cliente (docs/consolidacao/01 §6): sessão válida, empresa
 * activa lida da sessão (nunca do pedido), papel lido da base de dados e permissão verificada. Devolve o
 * cliente Prisma preso à empresa, o único que o código de negócio usa.
 *
 * Com a subscrição expirada ou suspensa a empresa fica pausada até regularizar (D-20): todas as acções
 * recusam, incluindo consultar, descarregar, exportar, configurações e utilizadores. Só a subscrição
 * (ver, escolher o plano e pagar) continua, para se poder regularizar.
 */
export async function tenantAction<R extends Resource>(
  resource: R,
  action: Action<R>,
): Promise<ActionResult<TenantActionContext>> {
  const session = await getSession();
  if (!session) return failure(NO_SESSION);
  const tenantId = await restoreActiveTenant(session);
  if (!tenantId) return failure("Crie ou escolha uma empresa antes de continuar.");
  const member = await prisma.member.findFirst({
    where: { organizationId: tenantId, userId: session.user.id },
    select: { role: true },
  });
  if (!member || !isTenantRole(member.role)) return failure(NOT_ALLOWED);
  const role = member.role;
  if (!can(role, resource, action)) return failure(NOT_ALLOWED);
  const entitlements = await entitlementsFor(tenantId);
  const paused = resource === "subscription" ? null : closedReason(entitlements);
  if (paused) return { ok: false, error: paused, paused: true };
  return ok({
    userId: session.user.id,
    userName: session.user.name,
    tenantId,
    role,
    db: tenantDb(tenantId),
    entitlements,
    can: (r, a) => can(role, r, a),
  });
}

export { databaseErrorCode } from "./database-error";
