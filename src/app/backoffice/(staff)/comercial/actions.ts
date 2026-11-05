"use server";

import { refresh } from "next/cache";
import { prisma } from "@/lib/server/prisma";
import { platformAuditData } from "@/modules/platform-admin/audit";
import { createPromo, deactivatePromo } from "@/modules/platform-admin/commercial-store";
import { publishPlanVersion } from "@/modules/platform-admin/plan-publish";
import type { PromoInput } from "@/modules/platform-admin/domain/promo";
import { platformActor, platformFailure, platformOk, type PlatformActionResult } from "@/modules/platform-admin/guards";

/** Códigos promocionais (doc. 03 §3.4, D-21): só o PLATFORM_ADMIN cria e desactiva. Nunca se editam nem apagam. */
type Result = PlatformActionResult<string | undefined>;

export async function createPromoAction(input: PromoInput): Promise<Result> {
  const who = await platformActor("promo.manage");
  if (!who.ok) return who;
  const result = await createPromo(who.value, input);
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk("O código foi criado.");
}

export async function deactivatePromoAction(id: string, reason: string): Promise<Result> {
  const who = await platformActor("promo.manage");
  if (!who.ok) return who;
  const result = await deactivatePromo(who.value, id, reason);
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk("O código foi desactivado. As referências já geradas com ele mantêm o desconto.");
}

/** Publicar uma versão de plano decidida pelo responsável (D-04): só o PLATFORM_ADMIN, com motivo, uma única vez. */
export async function publishPlanVersionAction(id: string, reason: string): Promise<Result> {
  const who = await platformActor("plan.publish");
  if (!who.ok) return who;
  const actor = who.value;
  const result = await publishPlanVersion(prisma, { id, reason, actorId: actor.userId }, (entry) =>
    platformAuditData({ action: "plan_version.published", actorId: actor.userId, actorRole: actor.role, targetType: "plan_version", targetId: id, reason: entry.reason, metadata: entry.metadata, ip: actor.ip, userAgent: actor.userAgent }),
  );
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk(`Publicada. A versão ${result.version} do ${result.planCode} já se pode comprar.`);
}
