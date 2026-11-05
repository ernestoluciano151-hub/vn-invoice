"use server";

import { refresh } from "next/cache";
import { addPlatformNote } from "@/modules/platform-admin/companies-store";
import { platformActor, platformFailure, platformOk, type PlatformActionResult } from "@/modules/platform-admin/guards";

/** Nota interna num pedido de eliminação (Fase 6.4). Não há acção que apague dados. */
export async function addDeletionNoteAction(requestId: string, body: string): Promise<PlatformActionResult<string | undefined>> {
  const who = await platformActor("deletion.notes");
  if (!who.ok) return who;
  const result = await addPlatformNote(who.value, { targetType: "deletion_request", targetId: requestId, body });
  if (!result.ok) return platformFailure(result.error);
  refresh();
  return platformOk(undefined);
}
