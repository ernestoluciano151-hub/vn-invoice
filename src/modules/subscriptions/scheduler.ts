/**
 * Tarefa agendada das subscrições (doc. 04 §5 e §6): transições por data e avisos do trial e da renovação. Idempotente: cada transição é condicional ao estado
 * gravado e cada aviso tem chave única por empresa, por isso duas voltas ao mesmo tempo, ou repetidas, não
 * duplicam nada. Só passa estados para a frente por datas; nunca activa uma subscrição.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import type { AuditEntry } from "../audit/domain/audit-entry.ts";
import type { EmailKind } from "../communications/email/outbox-policy.ts";
import type { EmailMessage } from "../communications/email/sender.ts";
import { subscriptionNoticeEmail } from "../communications/email/templates.ts";
import { DURATIONS, type Duration } from "../plans/domain/catalog.ts";
import { GRACE_DAYS, RENEWAL_NOTICE_DAYS, TRIAL_NOTICE_DAYS } from "./config/policy.ts";
import { NOTICE_MESSAGES, type NoticeKind, type NoticeMessage } from "./domain/notice-messages.ts";
import { dueRenewalNotice, dueTrialNotice } from "./domain/notices.ts";
import { effectiveStatus, isSubscriptionStatus } from "./domain/status.ts";
import { switchStartedContracts } from "./activation.ts";
import { expireOrders } from "./orders-store.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const isDuration = (value: unknown): value is Duration => (DURATIONS as readonly unknown[]).includes(value);
const BATCH = 200;

export type SubscriptionSchedulerDeps = {
  enqueue: (kind: EmailKind, message: EmailMessage) => Promise<unknown>;
  audit: (entry: AuditEntry) => Promise<void>;
  /** Endereço da página de subscrição, para o botão do email. */
  subscriptionUrl: string;
  /** Textos dos avisos (por omissão, o catálogo aprovado pelo responsável). */
  messages?: Record<NoticeKind, NoticeMessage>;
};

export type TickResult = { transitions: number; notices: number; unapproved: number; expiredOrders: number; switchedContracts: number };

export function createSubscriptionScheduler(db: PrismaClient, deps: SubscriptionSchedulerDeps) {
  async function applyTransitions(now: Date): Promise<number> {
    // Só as que já mudaram de estado pelas datas: cada uma sai da lista depois de tratada.
    const graceStart = new Date(now.getTime() - GRACE_DAYS * DAY_MS);
    const due = await db.subscription.findMany({
      where: {
        OR: [
          { status: "trialing", trialEndsAt: { lte: now } },
          { status: { in: ["active", "cancelled"] }, OR: [{ periodEndsAt: null }, { periodEndsAt: { lte: now } }] },
          { status: "past_due", OR: [{ periodEndsAt: null }, { periodEndsAt: { lte: graceStart } }] },
        ],
      },
      select: { tenantId: true, status: true, trialEndsAt: true, periodEndsAt: true },
      orderBy: { tenantId: "asc" },
    });
    let count = 0;
    for (const sub of due) {
      if (!isSubscriptionStatus(sub.status)) continue;
      const next = effectiveStatus({ status: sub.status, trialEndsAt: sub.trialEndsAt, periodEndsAt: sub.periodEndsAt }, now);
      if (next === sub.status) continue;
      const changed = await db.subscription.updateMany({ where: { tenantId: sub.tenantId, status: sub.status }, data: { status: next, statusChangedAt: now } });
      if (changed.count !== 1) continue;
      count += 1;
      await deps.audit({ action: "subscription.status_changed", tenantId: sub.tenantId, targetType: "subscription", targetId: sub.tenantId, metadata: { from: sub.status, to: next, reason: "date" } });
    }
    return count;
  }

  /** Envia um aviso uma só vez (chave única por empresa); devolve se foi enviado, ou «unapproved». */
  async function deliver(tenantId: string, companyName: string, kind: NoticeKind, key: string): Promise<"sent" | "unapproved" | "skipped"> {
    const message = (deps.messages ?? NOTICE_MESSAGES)[kind];
    // Texto por aprovar: o aviso fica por enviar (a faixa da app aparece na mesma).
    if (!message.approved) return "unapproved";
    // A chave única decide quem envia: só quem grava o aviso põe os emails na fila.
    const claimed = await db.subscriptionNotice.createMany({ data: [{ tenantId, kind: key }], skipDuplicates: true });
    if (claimed.count !== 1) return "skipped";
    const owners = await db.member.findMany({ where: { organizationId: tenantId, role: "owner" }, select: { user: { select: { email: true } } } });
    for (const owner of owners) {
      await deps.enqueue("subscription", {
        to: owner.user.email,
        ...subscriptionNoticeEmail({ companyName, subject: message.subject, paragraphs: message.paragraphs, url: deps.subscriptionUrl }),
      });
    }
    await deps.audit({ action: "subscription.notice_sent", tenantId, targetType: "subscription", targetId: tenantId, metadata: { kind, recipients: owners.length } });
    return "sent";
  }

  type Candidate = { tenantId: string; status: string; trialEndsAt: Date; periodEndsAt: Date | null; contractId: string | null; duration: string | null; name: string };

  /**
   * Empresas que podem ter um aviso por enviar: perto do fim do trial ou do período pago, em atraso, ou
   * pausadas sem o aviso de pausa. Por páginas, para que as já avisadas não tapem as outras.
   */
  async function candidates(now: Date): Promise<Candidate[]> {
    const horizon = new Date(now.getTime() + Math.max(...TRIAL_NOTICE_DAYS, ...RENEWAL_NOTICE_DAYS.LONGER) * DAY_MS);
    const out: Candidate[] = [];
    let after = "";
    for (;;) {
      const page = await db.$queryRaw<Candidate[]>`
        SELECT s."tenant_id" AS "tenantId", s."status", s."trial_ends_at" AS "trialEndsAt", s."period_ends_at" AS "periodEndsAt",
               c."id" AS "contractId", c."duration", o."name"
        FROM "subscriptions" s
        JOIN "organization" o ON o."id" = s."tenant_id"
        LEFT JOIN "subscription_contracts" c ON c."id" = s."current_contract_id"
        WHERE s."tenant_id" > ${after}
          AND (
            (c."id" IS NULL AND s."status" = 'trialing' AND s."trial_ends_at" <= ${horizon})
            OR (c."id" IS NULL AND s."status" = 'expired' AND NOT EXISTS (
              SELECT 1 FROM "subscription_notices" n WHERE n."tenant_id" = s."tenant_id" AND n."kind" = 'trial_ended'))
            OR (c."id" IS NOT NULL AND s."status" IN ('active', 'past_due') AND s."period_ends_at" <= ${horizon})
            OR (c."id" IS NOT NULL AND s."status" = 'expired' AND NOT EXISTS (
              SELECT 1 FROM "subscription_notices" n WHERE n."tenant_id" = s."tenant_id" AND n."kind" = 'renewal_paused:' || c."id"::text))
          )
        ORDER BY s."tenant_id" LIMIT ${BATCH}`;
      out.push(...page);
      if (page.length < BATCH) break;
      after = page[page.length - 1].tenantId;
    }
    return out;
  }

  async function sendNotices(now: Date): Promise<{ sent: number; unapproved: number }> {
    let sent = 0;
    let unapproved = 0;
    for (const c of await candidates(now)) {
      const done = new Set((await db.subscriptionNotice.findMany({ where: { tenantId: c.tenantId }, select: { kind: true } })).map((d) => d.kind));
      let kind: NoticeKind | null = null;
      let key = "";
      if (!c.contractId && (c.status === "trialing" || c.status === "expired")) {
        kind = dueTrialNotice({ trialEndsAt: c.trialEndsAt, status: c.status, now, sent: done });
        key = kind ?? "";
      } else if (c.contractId && c.periodEndsAt && isDuration(c.duration) && (c.status === "active" || c.status === "past_due" || c.status === "expired")) {
        // Os avisos de renovação repetem-se em cada contrato: a chave leva o contrato.
        const suffix = `:${c.contractId}`;
        const sentForContract = new Set([...done].filter((k) => k.endsWith(suffix)).map((k) => k.slice(0, -suffix.length)));
        kind = dueRenewalNotice({ periodEndsAt: c.periodEndsAt, duration: c.duration, status: c.status, now, sent: sentForContract });
        key = kind ? `${kind}${suffix}` : "";
      }
      if (!kind) continue;
      const result = await deliver(c.tenantId, c.name, kind, key);
      if (result === "sent") sent += 1;
      if (result === "unapproved") unapproved += 1;
    }
    return { sent, unapproved };
  }

  return {
    async tick(now = new Date()): Promise<TickResult> {
      // Renovações pagas antes do fim: o novo contrato passa a valer no dia em que começa.
      const switchedContracts = await switchStartedContracts(db, now);
      const transitions = await applyTransitions(now);
      // Pedidos por pagar fora do prazo: libertam o código promocional que tinham reservado.
      const expired = await expireOrders(db, now);
      for (const order of expired) {
        await deps.audit({ action: "subscription.order_expired", tenantId: order.tenantId, targetType: "subscription_order", targetId: order.id });
      }
      const notices = await sendNotices(now);
      return { transitions, notices: notices.sent, unapproved: notices.unapproved, expiredOrders: expired.length, switchedContracts };
    },
  };
}
