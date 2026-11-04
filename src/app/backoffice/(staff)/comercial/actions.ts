"use server";

import { refresh } from "next/cache";
import { createPromo, deactivatePromo } from "@/modules/platform-admin/commercial-store";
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
