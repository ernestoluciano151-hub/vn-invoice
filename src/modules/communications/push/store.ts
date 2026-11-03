/**
 * Subscrições e escolhas de notificações push na base de dados (doc. 05 §11). Infraestrutura: recebe o
 * cliente Prisma, para os testes usarem a base de testes. As escolhas ficam provadas em consent_events,
 * com a versão do texto, como os consentimentos de email.
 */
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { changedCategories, PUSH_CONSENT_PURPOSE, PUSH_TEXT_VERSION, type PushChoices } from "./domain/categories.ts";
import { deviceLabel, type PushSubscriptionInput } from "./domain/payload.ts";

/** Um utilizador não precisa de mais do que isto; acima, o dispositivo mais antigo sai. */
export const MAX_DEVICES_PER_USER = 10;

export type PushDevice = { id: string; label: string; createdAt: Date; endpoint: string };

export function createPushStore(db: PrismaClient) {
  return {
    async preferences(userId: string): Promise<PushChoices | null> {
      const row = await db.pushPreference.findUnique({ where: { userId } });
      return row ? { reminders: row.reminders, tips: row.tips, offers: row.offers } : null;
    },

    /** Grava as escolhas e a prova de cada mudança numa só transacção. */
    async savePreferences(userId: string, next: PushChoices, ip: string | null) {
      await db.$transaction(async (tx) => {
        const row = await tx.pushPreference.findUnique({ where: { userId } });
        const previous = row ? { reminders: row.reminders, tips: row.tips, offers: row.offers } : undefined;
        const changed = changedCategories(next, previous);
        await tx.pushPreference.upsert({ where: { userId }, create: { userId, ...next }, update: next });
        if (changed.length) {
          await tx.consentEvent.createMany({
            data: changed.map((c) => ({ userId, purpose: PUSH_CONSENT_PURPOSE[c], value: next[c], source: "preferences", textVersion: PUSH_TEXT_VERSION, ip })),
          });
        }
      });
    },

    async devices(userId: string): Promise<PushDevice[]> {
      const rows = await db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true, deviceLabel: true, createdAt: true, endpoint: true } });
      return rows.map((r) => ({ id: r.id, label: r.deviceLabel, createdAt: r.createdAt, endpoint: r.endpoint }));
    },

    /**
     * Regista (ou renova) este dispositivo para a pessoa. O mesmo endereço noutra conta passa para esta: um
     * browser só tem uma subscrição, e quem entrou nele por último é quem recebe.
     */
    async subscribe(userId: string, subscription: PushSubscriptionInput, userAgent: string | null) {
      const data = { userId, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, deviceLabel: deviceLabel(userAgent), failures: 0 };
      await db.$transaction(async (tx) => {
        await tx.pushSubscription.upsert({ where: { endpoint: subscription.endpoint }, create: { endpoint: subscription.endpoint, ...data }, update: data });
        const extra = await tx.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES_PER_USER, select: { id: true } });
        if (extra.length) await tx.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
      });
    },

    /** Só apaga o dispositivo se for desta pessoa. */
    async unsubscribe(userId: string, endpoint: string): Promise<boolean> {
      const { count } = await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
      return count > 0;
    },

    async removeDevice(userId: string, id: string): Promise<boolean> {
      const { count } = await db.pushSubscription.deleteMany({ where: { userId, id } });
      return count > 0;
    },
  };
}

export type PushStore = ReturnType<typeof createPushStore>;
