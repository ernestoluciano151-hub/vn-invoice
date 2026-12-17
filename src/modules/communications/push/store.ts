/**
 * Subscrições e escolhas de notificações push na base de dados (doc. 05 §11). Infraestrutura: recebe o
 * cliente Prisma, para os testes usarem a base de testes. As escolhas ficam provadas em consent_events,
 * com a versão do texto, como os consentimentos de email. Cada dispositivo que sai deixa o motivo em
 * push_subscription_removals (revisão de 16/12/2026), só com o resumo do endereço.
 */
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "../../../generated/prisma/client.ts";
import { changedCategories, PUSH_CONSENT_PURPOSE, PUSH_TEXT_VERSION, type PushChoices } from "./domain/categories.ts";
import { deviceLabel, type PushSubscriptionInput } from "./domain/payload.ts";
import { canReplaceSubscription, REMOVAL_NOTICE_MS, type RemovalReason } from "./domain/removal.ts";

/** Um utilizador não precisa de mais do que isto; acima, o dispositivo mais antigo sai. */
export const MAX_DEVICES_PER_USER = 10;

export type PushDevice = { id: string; label: string; createdAt: Date; endpoint: string };
export type PushRemovalView = { endpointHash: string; reason: RemovalReason; createdAt: Date };

/** O mesmo resumo que a página da conta calcula no browser (SHA-256 do endereço, em hexadecimal). */
export function endpointHash(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

type Tx = Prisma.TransactionClient | PrismaClient;

/** Regista porque é que um dispositivo saiu. Nunca guarda o endereço nem as chaves. */
export async function recordRemoval(
  tx: Tx,
  removed: { userId: string; endpoint: string; deviceLabel: string },
  reason: RemovalReason,
  statusCode: number | null = null,
  at?: Date,
) {
  await tx.pushSubscriptionRemoval.create({
    data: { userId: removed.userId, endpointHash: endpointHash(removed.endpoint), deviceLabel: removed.deviceLabel, reason, statusCode, ...(at ? { createdAt: at } : {}) },
  });
}

export function createPushStore(db: PrismaClient, now: () => Date = () => new Date()) {
  async function upsertDevice(tx: Prisma.TransactionClient, userId: string, subscription: PushSubscriptionInput, userAgent: string | null) {
    const data = { userId, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, deviceLabel: deviceLabel(userAgent), failures: 0 };
    const previous = await tx.pushSubscription.findUnique({ where: { endpoint: subscription.endpoint }, select: { userId: true, endpoint: true, deviceLabel: true } });
    if (previous && previous.userId !== userId) await recordRemoval(tx, previous, "moved");
    await tx.pushSubscription.upsert({ where: { endpoint: subscription.endpoint }, create: { endpoint: subscription.endpoint, ...data }, update: data });
    const extra = await tx.pushSubscription.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: MAX_DEVICES_PER_USER,
      select: { id: true, userId: true, endpoint: true, deviceLabel: true },
    });
    for (const device of extra) {
      await tx.pushSubscription.delete({ where: { id: device.id } });
      await recordRemoval(tx, device, "limit");
    }
  }

  /** Apaga os dispositivos que correspondem ao filtro e deixa o motivo de cada um. */
  async function removeWhere(where: Prisma.PushSubscriptionWhereInput, reason: RemovalReason): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const rows = await tx.pushSubscription.findMany({ where, select: { id: true, userId: true, endpoint: true, deviceLabel: true } });
      for (const row of rows) {
        await tx.pushSubscription.delete({ where: { id: row.id } });
        await recordRemoval(tx, row, reason);
      }
      return rows.length > 0;
    });
  }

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

    /** Saídas recentes que a pessoa não pediu (para a página da conta explicar porque um browser deixou de receber). */
    async recentRemovals(userId: string): Promise<PushRemovalView[]> {
      const rows = await db.pushSubscriptionRemoval.findMany({
        where: { userId, reason: { in: ["expired", "failures", "limit", "moved"] }, createdAt: { gt: new Date(now().getTime() - REMOVAL_NOTICE_MS) } },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { endpointHash: true, reason: true, createdAt: true },
      });
      return rows.map((r) => ({ endpointHash: r.endpointHash, reason: r.reason as RemovalReason, createdAt: r.createdAt }));
    },

    /**
     * Regista (ou renova) este dispositivo para a pessoa. O mesmo endereço noutra conta passa para esta: um
     * browser só tem uma subscrição, e quem entrou nele por último é quem recebe.
     */
    async subscribe(userId: string, subscription: PushSubscriptionInput, userAgent: string | null) {
      await db.$transaction((tx) => upsertDevice(tx, userId, subscription, userAgent));
    },

    /**
     * O browser renovou a subscrição (evento pushsubscriptionchange no service worker). Só troca se o endereço
     * antigo for desta pessoa: ainda registado, ou saído há pouco por ter expirado ou falhado. Um dispositivo
     * que a pessoa desligou não volta sozinho.
     */
    async replace(userId: string, oldEndpoint: string, subscription: PushSubscriptionInput, userAgent: string | null): Promise<boolean> {
      const hash = endpointHash(oldEndpoint);
      return db.$transaction(async (tx) => {
        const current = await tx.pushSubscription.findUnique({ where: { endpoint: oldEndpoint }, select: { id: true, userId: true, endpoint: true, deviceLabel: true } });
        const lastRemoval = await tx.pushSubscriptionRemoval.findFirst({ where: { userId, endpointHash: hash }, orderBy: { createdAt: "desc" }, select: { reason: true, createdAt: true } });
        const allowed = canReplaceSubscription({
          registeredTo: current?.userId ?? null,
          userId,
          lastRemoval: lastRemoval ? { reason: lastRemoval.reason as RemovalReason, at: lastRemoval.createdAt } : null,
          now: now(),
        });
        if (!allowed) return false;
        if (current && oldEndpoint !== subscription.endpoint) {
          await tx.pushSubscription.delete({ where: { id: current.id } });
          await recordRemoval(tx, current, "replaced");
        }
        await upsertDevice(tx, userId, subscription, userAgent);
        return true;
      });
    },

    /** Só apaga o dispositivo se for desta pessoa. */
    async unsubscribe(userId: string, endpoint: string): Promise<boolean> {
      return removeWhere({ userId, endpoint }, "user");
    },

    async removeDevice(userId: string, id: string): Promise<boolean> {
      return removeWhere({ userId, id }, "user");
    },
  };
}

export type PushStore = ReturnType<typeof createPushStore>;
