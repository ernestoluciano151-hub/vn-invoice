import { can, isTenantRole } from "@/modules/authorization/domain/permissions";
import { loadPushConfig } from "@/modules/communications/push/config";
import { createPushScheduler } from "@/modules/communications/push/scheduler";
import { createWebPushSender } from "@/modules/communications/push/sender";
import { createPushStore } from "@/modules/communications/push/store";
import { prisma } from "./prisma";

/**
 * Notificações push do servidor (doc. 05 §11). Desligadas (PUSH_ENABLED), não há remetente nem envios; as
 * escolhas e os dispositivos continuam a poder ser vistos e apagados pela pessoa.
 */
export const pushConfig = loadPushConfig(process.env);
export const pushStore = createPushStore(prisma);

/** Recebem lembretes dos rascunhos os papéis que podem criar facturas na empresa. */
const canRemind = (role: string) => isTenantRole(role) && can(role, "invoice", "create");

export const pushScheduler = pushConfig.enabled
  ? createPushScheduler(prisma, createWebPushSender({ publicKey: pushConfig.publicKey, privateKey: pushConfig.privateKey, subject: pushConfig.subject }), { canRemind })
  : null;
