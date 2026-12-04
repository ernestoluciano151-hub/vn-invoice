import { cache } from "react";
import { recordAudit } from "@/modules/audit/recorder";
import { createSubscriptionScheduler } from "@/modules/subscriptions/scheduler";
import { loadEntitlements } from "@/modules/subscriptions/store";
import { emailOutbox } from "./email-outbox";
import { enqueueSubscriptionExpired } from "./marketing";
import { prisma } from "./prisma";

/** O que a empresa activa pode fazer agora (estado, limites e acessos), lido no servidor a cada pedido. */
export const entitlementsFor = (tenantId: string, now = new Date()) => loadEntitlements(prisma, tenantId, now);

/** O mesmo, lido uma só vez por pedido de página (os layouts e a página partilham a leitura). */
export const requestEntitlements = cache((tenantId: string) => entitlementsFor(tenantId));

/** Transições por data e avisos do fim do trial (doc. 04 §5 e §6). */
export const subscriptionScheduler = createSubscriptionScheduler(prisma, {
  enqueue: (kind, message) => emailOutbox.enqueue(kind, message),
  // A passagem a «expired» pelas datas também entra na fila da Brevo (docs/brevo.md B1), depois de auditada.
  audit: async (entry) => {
    await recordAudit(entry);
    if (entry.action === "subscription.status_changed" && entry.tenantId && entry.metadata?.to === "expired") {
      await enqueueSubscriptionExpired(entry.tenantId, new Date());
    }
  },
  subscriptionUrl: `${process.env.BETTER_AUTH_URL}/app/subscription`,
});
