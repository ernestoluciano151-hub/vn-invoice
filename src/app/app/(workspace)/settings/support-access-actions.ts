"use server";

/**
 * Acesso assistido (D-07, doc. 03 §5) na área da empresa. Ver o estado pede `settings:view`; autorizar ou
 * terminar pede `settings:update` (proprietário e administrador). A empresa vem sempre da sessão.
 */
import { prisma } from "@/lib/server/prisma";
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { recordAudit } from "@/modules/audit/recorder";
import { activeGrant, assistedAccessHistory, grantAssistedAccess, revokeAssistedAccess, type GrantView } from "@/modules/support/assisted-access-store";

export type SupportAccessView = {
  active: { expiresAt: string } | null;
  grants: GrantView[];
  views: { id: string; at: string; who: string; what: string }[];
  canManage: boolean;
};

export async function loadSupportAccess(): Promise<ActionResult<SupportAccessView>> {
  const guard = await tenantAction("settings", "view");
  if (!guard.ok) return guard;
  const now = new Date();
  const [open, history] = await Promise.all([activeGrant(prisma, guard.value.tenantId, now), assistedAccessHistory(prisma, guard.value.tenantId, now)]);
  return ok({ active: open ? { expiresAt: open.expiresAt.toISOString() } : null, ...history, canManage: guard.value.can("settings", "update") });
}

export async function grantSupportAccess(): Promise<ActionResult<{ expiresAt: string }>> {
  const guard = await tenantAction("settings", "update");
  if (!guard.ok) return guard;
  const { tenantId, userId } = guard.value;
  const result = await grantAssistedAccess(prisma, { tenantId, userId });
  if (!result.ok) return failure(result.error);
  await recordAudit({ action: "support.access_granted", tenantId, actorId: userId, targetType: "support_access_grant", targetId: result.value.id, metadata: { expiresAt: result.value.expiresAt.toISOString() } });
  return ok({ expiresAt: result.value.expiresAt.toISOString() });
}

export async function revokeSupportAccess(): Promise<ActionResult> {
  const guard = await tenantAction("settings", "update");
  if (!guard.ok) return guard;
  const { tenantId, userId } = guard.value;
  const result = await revokeAssistedAccess(prisma, { tenantId, userId });
  if (!result.ok) return failure(result.error);
  await recordAudit({ action: "support.access_revoked", tenantId, actorId: userId, targetType: "support_access_grant", targetId: result.value.id });
  return ok(undefined);
}
