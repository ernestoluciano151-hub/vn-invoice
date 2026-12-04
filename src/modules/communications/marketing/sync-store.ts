/**
 * Fila de sincronização com a Brevo na base de dados (docs/brevo.md B1, passo 4), no molde da email_outbox:
 * uma linha por mudança com chave de idempotência, gravada depois da transacção de negócio, e novas tentativas.
 *
 * Cada linha é decidida no momento do envio, com o estado de agora: o consentimento comercial em vigor
 * (readConsents), o contacto montado agora e o que já está na Brevo. Por isso uma linha antiga nunca envia um
 * «sim» que entretanto foi retirado. As linhas da mesma pessoa saem por ordem: uma só fica pronta quando as
 * anteriores dessa pessoa já saíram ou desistiram.
 *
 * Desligada (`enabled: false`), a fila continua a aceitar linhas (ficam à espera) mas o processador não reserva
 * nada nem chama o cliente: zero pedidos à rede.
 */
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { readConsents } from "../consent-queries.ts";
import { MarketingSyncError, type MarketingContacts } from "./contacts.ts";
import {
  SYNC_STUCK_AFTER_MS,
  TRIAL_PLAN_LABEL,
  afterSyncFailure,
  firstNameOf,
  isMarketingSyncKind,
  planSync,
  type MarketingContact,
  type MarketingSyncKind,
  type SyncPlan,
  type SyncStep,
  type SyncedState,
} from "./domain/sync.ts";

export type SyncRequest = { kind: MarketingSyncKind; userId: string; tenantId?: string | null; key: string };

type Claimed = { id: string; kind: string; user_id: string; tenant_id: string | null; attempts: number; created_at: Date };

const LOG_KIND: Record<SyncStep["op"], string> = { upsert: "contact_upsert", remove: "contact_remove", event: "event" };

/** Motivo curto para guardar: nunca a mensagem de um erro desconhecido (pode ter o email). */
function reason(error: unknown): string {
  if (error instanceof MarketingSyncError) return error.message.slice(0, 120);
  return error instanceof Error ? error.name : "erro desconhecido";
}

export type MarketingSyncOptions = { enabled: boolean; now?: () => Date };

export function createMarketingSync(db: PrismaClient, contacts: MarketingContacts, options: MarketingSyncOptions) {
  const now = options.now ?? (() => new Date());

  /** O contacto de agora: só os cinco dados permitidos, lidos da conta e da empresa. */
  async function loadContact(userId: string, tenantId: string | null): Promise<MarketingContact | null> {
    const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
    if (!user) return null;
    // A empresa do evento, se a pessoa ainda for membro dela; senão a primeira de que é proprietária (ou membro).
    const memberships = await db.member.findMany({ where: { userId }, select: { organizationId: true, role: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 50 });
    const chosen =
      memberships.find((m) => m.organizationId === tenantId) ?? memberships.find((m) => m.role === "owner") ?? memberships[0] ?? null;
    let companyName = "";
    let plan = "";
    let subscriptionStatus = "";
    if (chosen) {
      const org = await db.organization.findUnique({
        where: { id: chosen.organizationId },
        select: { name: true, subscription: { select: { status: true, currentContract: { select: { planVersion: { select: { planCode: true } } } } } } },
      });
      companyName = org?.name ?? "";
      subscriptionStatus = org?.subscription?.status ?? "";
      plan = org?.subscription ? (org.subscription.currentContract?.planVersion.planCode ?? TRIAL_PLAN_LABEL) : "";
    }
    return { email: user.email, firstName: firstNameOf(user.name), companyName, plan, subscriptionStatus };
  }

  /** O que a Brevo tem desta pessoa: a última linha enviada que pôs ou tirou o contacto. */
  async function syncedState(userId: string): Promise<SyncedState> {
    const last = await db.marketingSyncOutbox.findFirst({
      where: { userId, status: "sent", action: { in: ["upsert", "remove"] } },
      orderBy: [{ processedAt: "desc" }, { createdAt: "desc" }],
      select: { action: true, contactEmail: true, payloadHash: true },
    });
    if (last?.action === "upsert" && last.contactEmail) return { inBrevo: true, email: last.contactEmail, payloadHash: last.payloadHash };
    return { inBrevo: false };
  }

  async function log(row: Claimed, step: SyncStep, outcome: "sent" | "failed") {
    await db.communicationLog.create({
      data: {
        userId: row.user_id,
        purpose: "commercial",
        tool: "brevo",
        kind: LOG_KIND[step.op],
        reference: step.op === "event" ? step.name : null,
        outcome,
        syncId: row.id,
      },
    });
  }

  async function run(step: SyncStep) {
    if (step.op === "upsert") return contacts.upsertContact(step.contact);
    if (step.op === "remove") return contacts.removeContact(step.email);
    return contacts.recordEvent(step.email, step.name);
  }

  async function deliver(row: Claimed): Promise<"sent" | "pending" | "failed"> {
    if (!isMarketingSyncKind(row.kind)) {
      await db.marketingSyncOutbox.update({ where: { id: row.id }, data: { status: "failed", lastError: "tipo desconhecido", processedAt: now() } });
      return "failed";
    }
    // O consentimento confere-se outra vez aqui, mesmo antes de sair (docs/brevo.md §2, regra 1).
    const consents = await readConsents(db, row.user_id);
    const contact = row.kind === "account_deleted" ? null : await loadContact(row.user_id, row.tenant_id);
    const synced = await syncedState(row.user_id);
    const plan: SyncPlan = planSync({ kind: row.kind, commercialConsent: consents.choices.commercial, contact, synced });

    let current: SyncStep | null = null;
    try {
      for (const step of plan.steps) {
        current = step;
        await run(step);
        await log(row, step, "sent");
      }
    } catch (error) {
      if (current) await log(row, current, "failed");
      const permanent = error instanceof MarketingSyncError && error.permanent;
      const outcome = afterSyncFailure(row.attempts, now(), permanent);
      await db.marketingSyncOutbox.update({
        where: { id: row.id },
        data:
          outcome.status === "pending"
            ? { status: "pending", nextAttemptAt: outcome.nextAttemptAt, lastError: reason(error) }
            : { status: "failed", lastError: reason(error), processedAt: now() },
      });
      console.error(`[brevo] tentativa ${row.attempts} de «${row.kind}» falhou: ${reason(error)}`);
      return outcome.status;
    }

    const upsert = plan.steps.find((s): s is Extract<SyncStep, { op: "upsert" }> => s.op === "upsert");
    const kept = plan.action === "upsert" ? (upsert ? { email: upsert.contact.email, hash: upsert.payloadHash } : synced.inBrevo ? { email: synced.email, hash: synced.payloadHash } : null) : null;
    await db.marketingSyncOutbox.update({
      where: { id: row.id },
      data: { status: "sent", action: plan.action, contactEmail: kept?.email ?? null, payloadHash: kept?.hash ?? null, processedAt: now(), lastError: null },
    });
    // O contacto saiu da Brevo: o endereço deixa de ser preciso nas linhas desta pessoa.
    if (plan.action === "remove") {
      await db.marketingSyncOutbox.updateMany({ where: { userId: row.user_id, contactEmail: { not: null } }, data: { contactEmail: null } });
    }
    return "sent";
  }

  async function enqueue(requests: SyncRequest[]): Promise<number> {
    if (!requests.length) return 0;
    const created = await db.marketingSyncOutbox.createMany({
      data: requests.map((r) => ({ kind: r.kind, userId: r.userId, tenantId: r.tenantId ?? null, idempotencyKey: r.key })),
      skipDuplicates: true,
    });
    return created.count;
  }

  /** Reserva linhas prontas, uma de cada vez por pessoa e pela ordem em que entraram. */
  async function claim(limit: number): Promise<Claimed[]> {
    const at = now();
    const stuckBefore = new Date(at.getTime() - SYNC_STUCK_AFTER_MS);
    const rows = await db.$queryRaw<Claimed[]>`
      update marketing_sync_outbox set status = 'sending', attempts = attempts + 1, next_attempt_at = ${at}
      where id in (
        select q.id from marketing_sync_outbox q
        where ((q.status = 'pending' and q.next_attempt_at <= ${at}) or (q.status = 'sending' and q.next_attempt_at <= ${stuckBefore}))
          and not exists (
            select 1 from marketing_sync_outbox p
            where p.user_id = q.user_id and p.id <> q.id
              and ((p.status = 'pending' and (p.created_at, p.id) < (q.created_at, q.id))
                or (p.status = 'sending' and p.next_attempt_at > ${stuckBefore}))
          )
        order by q.created_at, q.id
        limit ${limit}
        for update skip locked
      )
      returning id, kind, user_id, tenant_id, attempts, created_at`;
    return rows.sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id));
  }

  return {
    enabled: options.enabled,

    /**
     * Põe mudanças na fila (fora de qualquer transacção de negócio). A mesma chave duas vezes fica uma só linha.
     * Devolve quantas linhas entraram de facto.
     */
    enqueue,

    /** Um evento da subscrição de uma empresa: uma linha por proprietário (como os avisos da subscrição). */
    async enqueueForOwners(kind: MarketingSyncKind, tenantId: string, keyFor: (userId: string) => string): Promise<number> {
      const owners = await db.member.findMany({ where: { organizationId: tenantId, role: "owner" }, select: { userId: true } });
      return enqueue(owners.map((o) => ({ kind, userId: o.userId, tenantId, key: keyFor(o.userId) })));
    },

    /** Envia o que está pronto. Desligada, não reserva nada e não chama o cliente. */
    async processDue(limit = 20): Promise<{ sent: number; retried: number; failed: number }> {
      const result = { sent: 0, retried: 0, failed: 0 };
      if (!options.enabled) return result;
      // Por voltas: a linha seguinte de uma pessoa só fica pronta depois de a anterior sair.
      let handled = 0;
      while (handled < limit) {
        const rows = await claim(limit - handled);
        if (!rows.length) break;
        for (const row of rows) {
          const status = await deliver(row);
          if (status === "sent") result.sent += 1;
          else if (status === "pending") result.retried += 1;
          else result.failed += 1;
        }
        handled += rows.length;
      }
      return result;
    },
  };
}

export type MarketingSync = ReturnType<typeof createMarketingSync>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Para o backoffice: só contagens e datas, sem pessoas nem endereços. */
export async function marketingSyncOverview(db: PrismaClient, now = new Date()) {
  const monthAgo = new Date(now.getTime() - 30 * DAY_MS);
  const [byStatus, lastSent, failedMonth, lastFailure] = await Promise.all([
    db.marketingSyncOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
    db.marketingSyncOutbox.findFirst({ where: { status: "sent", action: { in: ["upsert", "remove"] } }, orderBy: { processedAt: "desc" }, select: { processedAt: true } }),
    db.communicationLog.count({ where: { tool: "brevo", outcome: "failed", occurredAt: { gte: monthAgo } } }),
    db.communicationLog.findFirst({ where: { tool: "brevo", outcome: "failed" }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } }),
  ]);
  return {
    byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])) as Record<string, number>,
    lastSentAt: lastSent?.processedAt?.toISOString() ?? null,
    failedLast30Days: failedMonth,
    lastFailureAt: lastFailure?.occurredAt.toISOString() ?? null,
  };
}
