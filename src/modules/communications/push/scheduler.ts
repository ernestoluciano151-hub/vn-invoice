/**
 * Envio das notificações push (doc. 05 §11). Infraestrutura: recebe o cliente Prisma, o remetente e o
 * relógio, para os testes. Corre de 10 em 10 minutos (instrumentation-node.ts) e pode correr em vários
 * processos ao mesmo tempo: a vaga diária única por pessoa (push_deliveries) impede envios a dobrar.
 * Lê dos documentos só o id, a empresa e a data da última alteração dos rascunhos; nada sai da base de
 * dados além da contagem.
 */
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { draftReminderMessage, nextMessage, PUSH_CATALOG, type PushMessage } from "./domain/catalog.ts";
import type { PushCategory } from "./domain/categories.ts";
import { buildPayload, type PushPayload } from "./domain/payload.ts";
import {
  dailySlot,
  DAY_MS,
  DRAFT_IDLE_MS,
  DRAFT_MAX_AGE_MS,
  draftReminderKey,
  draftsToRemind,
  groupOf,
  nextMarketingCategory,
  withinSendWindow,
  type PushGroup,
} from "./domain/policy.ts";
import { REMOVAL_RETENTION_MS } from "./domain/removal.ts";
import { PushSendError, type PushSender } from "./sender.ts";
import { recordRemoval } from "./store.ts";

/** Depois de tantas falhas seguidas (sem ser 404/410), o dispositivo deixa de receber. */
export const MAX_DEVICE_FAILURES = 10;
const BATCH = 200;

export type DeliveryOutcome = "sent" | "no_device" | "already_sent" | "failed";

export type PushSchedulerOptions = {
  now?: () => Date;
  /** Que papéis recebem lembretes dos rascunhos da empresa (vem da autorização, fora deste módulo). */
  canRemind: (role: string) => boolean;
  catalog?: readonly PushMessage[];
};

export function createPushScheduler(db: PrismaClient, sender: PushSender, options: PushSchedulerOptions) {
  const now = options.now ?? (() => new Date());
  const catalog = options.catalog ?? PUSH_CATALOG;

  /** Ocupa a vaga e envia para todos os dispositivos da pessoa. Sem nenhuma entrega, a vaga fica livre. */
  async function deliver(userId: string, slot: string, category: PushCategory | "test", messageKey: string, group: PushGroup, message: PushPayload): Promise<DeliveryOutcome> {
    const payload = buildPayload(message);
    const devices = await db.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, p256dh: true, auth: true, failures: true, deviceLabel: true } });
    if (devices.length === 0) return "no_device";
    let delivery: { id: string };
    try {
      // A data vem do mesmo relógio que decide os limites da semana.
      delivery = await db.pushDelivery.create({ data: { userId, slot, category, messageKey, createdAt: now() }, select: { id: true } });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") return "already_sent";
      throw error;
    }
    let delivered = 0;
    for (const device of devices) {
      try {
        await sender.send({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, group);
        delivered += 1;
        await db.pushSubscription.update({ where: { id: device.id }, data: { lastSuccessAt: now(), failures: 0 } });
      } catch (error) {
        const gone = error instanceof PushSendError && error.gone;
        const status = error instanceof PushSendError ? error.status : null;
        if (gone || device.failures + 1 >= MAX_DEVICE_FAILURES) {
          // O motivo fica guardado (só o resumo do endereço): a página da conta explica e o browser pode renovar.
          await db.$transaction(async (tx) => {
            const { count } = await tx.pushSubscription.deleteMany({ where: { id: device.id } });
            if (count > 0) await recordRemoval(tx, { userId, endpoint: device.endpoint, deviceLabel: device.deviceLabel }, gone ? "expired" : "failures", status, now());
          });
        } else {
          await db.pushSubscription.update({ where: { id: device.id }, data: { failures: { increment: 1 } } });
        }
        console.error(`[push] envio falhou: ${error instanceof Error ? error.message : "erro desconhecido"}${gone ? " (dispositivo retirado: expirado)" : device.failures + 1 >= MAX_DEVICE_FAILURES ? " (dispositivo retirado: falhas seguidas)" : ""}`);
      }
    }
    if (delivered === 0) {
      await db.pushDelivery.delete({ where: { id: delivery.id } });
      return "failed";
    }
    await db.pushDelivery.update({ where: { id: delivery.id }, data: { status: "sent", devices: delivered } });
    return "sent";
  }

  async function remindDrafts(userId: string, at: Date): Promise<DeliveryOutcome | null> {
    const memberships = await db.member.findMany({ where: { userId }, select: { organizationId: true, role: true } });
    const tenantIds = memberships.filter((m) => options.canRemind(m.role)).map((m) => m.organizationId);
    if (tenantIds.length === 0) return null;
    const drafts = await db.document.findMany({
      where: { tenantId: { in: tenantIds }, status: "draft", updatedAt: { lte: new Date(at.getTime() - DRAFT_IDLE_MS), gte: new Date(at.getTime() - DRAFT_MAX_AGE_MS) } },
      select: { tenantId: true, id: true, updatedAt: true },
    });
    if (drafts.length === 0) return null;
    const reminded = await db.pushDraftReminder.findMany({ where: { userId, documentId: { in: drafts.map((d) => d.id) } } });
    const done = new Set(reminded.map((r) => draftReminderKey({ tenantId: r.tenantId, id: r.documentId, updatedAt: r.documentUpdatedAt })));
    const pending = draftsToRemind(drafts, done, at);
    if (pending.length === 0) return null;
    const outcome = await deliver(userId, dailySlot("reminders", at), "reminders", "drafts", "reminders", { ...draftReminderMessage(pending.length), tag: "drafts" });
    if (outcome === "sent") {
      await db.pushDraftReminder.createMany({
        data: pending.map((d) => ({ userId, tenantId: d.tenantId, documentId: d.id, documentUpdatedAt: d.updatedAt })),
        skipDuplicates: true,
      });
    }
    return outcome;
  }

  async function sendMarketing(userId: string, enabled: { tips: boolean; offers: boolean }, at: Date): Promise<DeliveryOutcome | null> {
    const recent = await db.pushDelivery.findMany({
      where: { userId, status: "sent", category: { in: ["tips", "offers"] }, createdAt: { gt: new Date(at.getTime() - 7 * DAY_MS) } },
      select: { category: true, createdAt: true },
    });
    const category = nextMarketingCategory(enabled, recent.map((r) => ({ category: r.category as PushCategory, at: r.createdAt })), at);
    if (!category) return null;
    const sent = await db.pushDelivery.groupBy({ by: ["messageKey"], where: { userId, category, status: "sent" }, _max: { createdAt: true } });
    const lastSentAt = new Map(sent.map((s) => [s.messageKey, s._max.createdAt!]));
    const message = nextMessage(category, lastSentAt, catalog);
    if (!message) return null;
    return deliver(userId, dailySlot("marketing", at), category, message.key, groupOf(category), { title: message.title, body: message.body, url: message.url, tag: category });
  }

  return {
    /** Uma volta: lembretes e marketing para quem os pediu, dentro das horas e dos limites. */
    async tick(): Promise<Record<DeliveryOutcome, number>> {
      const at = now();
      const totals: Record<DeliveryOutcome, number> = { sent: 0, no_device: 0, already_sent: 0, failed: 0 };
      // Minimização: os motivos de saída só servem uns tempos.
      await db.pushSubscriptionRemoval.deleteMany({ where: { createdAt: { lt: new Date(at.getTime() - REMOVAL_RETENTION_MS) } } });
      const reminders = withinSendWindow("reminders", at);
      const marketing = withinSendWindow("marketing", at);
      if (!reminders && !marketing) return totals;
      let cursor: string | undefined;
      for (;;) {
        const page = await db.pushPreference.findMany({
          where: { OR: [{ reminders: true }, { tips: true }, { offers: true }], user: { pushSubscriptions: { some: {} } } },
          orderBy: { userId: "asc" },
          take: BATCH,
          ...(cursor ? { cursor: { userId: cursor }, skip: 1 } : {}),
        });
        for (const prefs of page) {
          const outcomes = [
            reminders && prefs.reminders ? await remindDrafts(prefs.userId, at) : null,
            marketing && (prefs.tips || prefs.offers) ? await sendMarketing(prefs.userId, prefs, at) : null,
          ];
          for (const outcome of outcomes) if (outcome) totals[outcome] += 1;
        }
        if (page.length < BATCH) break;
        cursor = page[page.length - 1].userId;
      }
      return totals;
    },

    /** Notificação de teste pedida pela própria pessoa (no máximo uma por minuto). */
    async sendTest(userId: string): Promise<DeliveryOutcome> {
      const at = now();
      const slot = `test:${at.toISOString().slice(0, 16)}`;
      return deliver(userId, slot, "test", "test", "reminders", {
        title: "Notificações ligadas",
        body: "É assim que as notificações do VN INVOICE lhe vão aparecer neste dispositivo.",
        url: "/app/conta",
        tag: "test",
      });
    },
  };
}

export type PushScheduler = ReturnType<typeof createPushScheduler>;
