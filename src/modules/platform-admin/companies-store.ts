import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import { GRACE_DAYS } from "@/modules/subscriptions/config/policy";
import { effectiveStatus, isSubscriptionStatus, type SubscriptionStatus } from "@/modules/subscriptions/domain/status";
import { platformAuditData } from "./audit";
import type { PlatformRole } from "./domain/permissions";
import { statusAfterSuspension, SUSPENSION_MESSAGES } from "./domain/suspension";
import { cleanReason, TEAM_MESSAGES } from "./domain/team";

/**
 * Empresas no backoffice (doc. 03 §3.1, D-33). A equipa vê metadados: identificação, contas e papéis, estado da
 * subscrição, contagens de documentos por mês (nunca o conteúdo), pagamentos (só quem tem `payment.read`),
 * suspensões, notas internas e pedidos de eliminação. Não há prolongamento do trial nem confirmação de pagamentos.
 */
export type Actor = { userId: string; role: PlatformRole; ip: string | null; userAgent: string | null };
export type StoreResult = { ok: true } | { ok: false; error: string };

export const COMPANY_FILTERS = ["all", "trialing", "active", "past_due", "expired", "suspended", "cancelled", "no_subscription"] as const;
export type CompanyFilter = (typeof COMPANY_FILTERS)[number];
export const PAGE_SIZE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isCompanyFilter(value: unknown): value is CompanyFilter {
  return typeof value === "string" && (COMPANY_FILTERS as readonly string[]).includes(value);
}

/** O filtro é pelo estado efectivo (as datas contam), não só pelo gravado. */
function statusWhere(filter: CompanyFilter, now: Date): Prisma.OrganizationWhereInput {
  const graceStart = new Date(now.getTime() - GRACE_DAYS * DAY_MS);
  const sub = (where: Prisma.SubscriptionWhereInput): Prisma.OrganizationWhereInput => ({ subscription: { is: where } });
  switch (filter) {
    case "all":
      return {};
    case "no_subscription":
      return { subscription: { is: null } };
    case "trialing":
      return sub({ status: "trialing", trialEndsAt: { gt: now } });
    case "suspended":
      return sub({ status: "suspended" });
    case "cancelled":
      return sub({ status: "cancelled", periodEndsAt: { gt: now } });
    case "active":
      return sub({ status: { in: ["active", "past_due"] }, periodEndsAt: { gt: now } });
    case "past_due":
      return sub({ status: { in: ["active", "past_due"] }, periodEndsAt: { lte: now, gt: graceStart } });
    case "expired":
      return {
        subscription: {
          is: {
            OR: [
              { status: "expired" },
              { status: "trialing", trialEndsAt: { lte: now } },
              { status: { in: ["active", "past_due"] }, OR: [{ periodEndsAt: null }, { periodEndsAt: { lte: graceStart } }] },
              { status: "cancelled", OR: [{ periodEndsAt: null }, { periodEndsAt: { lte: now } }] },
            ],
          },
        },
      };
  }
}

function effective(sub: { status: string; trialEndsAt: Date; periodEndsAt: Date | null } | null, now: Date): SubscriptionStatus | null {
  if (!sub || !isSubscriptionStatus(sub.status)) return null;
  return effectiveStatus({ status: sub.status, trialEndsAt: sub.trialEndsAt, periodEndsAt: sub.periodEndsAt }, now);
}

async function planNames(): Promise<Map<string, string>> {
  const plans = await prisma.plan.findMany({ select: { code: true, name: true } });
  return new Map(plans.map((p) => [p.code, p.name]));
}

export type CompanyListRow = {
  id: string;
  name: string;
  taxId: string | null;
  ownerEmail: string | null;
  members: number;
  status: SubscriptionStatus | null;
  planName: string | null;
  trialEndsAt: string | null;
  periodEndsAt: string | null;
  createdAt: string;
};

export async function listCompanies(input: { q?: string; status?: CompanyFilter; page?: number }, now = new Date()) {
  const q = (input.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.floor(input.page ?? 1));
  const search: Prisma.OrganizationWhereInput = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { profile: { is: { taxId: { contains: q.toUpperCase() } } } },
          { members: { some: { user: { email: { contains: q.toLowerCase() } } } } },
        ],
      }
    : {};
  const where: Prisma.OrganizationWhereInput = { AND: [search, statusWhere(input.status ?? "all", now)] };
  const [total, rows, names] = await Promise.all([
    prisma.organization.count({ where }),
    prisma.organization.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        createdAt: true,
        profile: { select: { taxId: true } },
        members: { where: { role: "owner" }, select: { user: { select: { email: true } } }, take: 1 },
        _count: { select: { members: true } },
        subscription: {
          select: { status: true, trialEndsAt: true, periodEndsAt: true, currentContract: { select: { planVersion: { select: { planCode: true } } } } },
        },
      },
    }),
    planNames(),
  ]);
  return {
    total,
    page,
    pageSize: PAGE_SIZE,
    rows: rows.map(
      (r): CompanyListRow => ({
        id: r.id,
        name: r.name,
        taxId: r.profile?.taxId ?? null,
        ownerEmail: r.members[0]?.user.email ?? null,
        members: r._count.members,
        status: effective(r.subscription, now),
        planName: r.subscription?.currentContract ? (names.get(r.subscription.currentContract.planVersion.planCode) ?? null) : null,
        trialEndsAt: r.subscription?.trialEndsAt.toISOString() ?? null,
        periodEndsAt: r.subscription?.periodEndsAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      }),
    ),
  };
}

/** Ficha da empresa. As secções que o papel não pode ver vêm a `null`. */
export async function companyFile(tenantId: string, can: (permission: "subscription.read" | "payment.read" | "deletion.read") => boolean, now = new Date()) {
  const org = await prisma.organization.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      createdAt: true,
      profile: { select: { taxId: true, data: true } },
      members: { orderBy: { createdAt: "asc" }, select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true, emailVerified: true, twoFactorEnabled: true } } } },
      subscription: {
        select: {
          status: true,
          trialStartedAt: true,
          trialEndsAt: true,
          periodEndsAt: true,
          statusChangedAt: true,
          currentContract: { select: { planVersion: { select: { planCode: true } } } },
        },
      },
    },
  });
  if (!org) return null;

  const months = lastMonths(now, 6);
  const memberIds = org.members.map((m) => m.user.id);
  const [names, usage, lastSignIns, suspensions, notes, contracts, attempts, deletions, sameName] = await Promise.all([
    planNames(),
    prisma.usageCounter.findMany({ where: { tenantId, month: { in: months } }, select: { month: true, documentsIssued: true } }),
    memberIds.length
      ? prisma.auditLog.groupBy({ by: ["actorId"], where: { action: "auth.sign_in", actorId: { in: memberIds } }, _max: { occurredAt: true } })
      : Promise.resolve([]),
    prisma.companySuspension.findMany({ where: { tenantId }, orderBy: { suspendedAt: "desc" }, take: 20 }),
    prisma.platformNote.findMany({ where: { targetType: "company", targetId: tenantId }, orderBy: { createdAt: "desc" }, take: 50 }),
    can("subscription.read")
      ? prisma.subscriptionContract.findMany({
          where: { tenantId },
          orderBy: { startsAt: "desc" },
          take: 20,
          select: { id: true, duration: true, startsAt: true, endsAt: true, paidAmount: true, discountAmount: true, promoCode: true, planVersion: { select: { planCode: true } } },
        })
      : Promise.resolve(null),
    can("payment.read")
      ? prisma.paymentAttempt.findMany({
          where: { tenantId },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, status: true, amount: true, referenceNumber: true, createdAt: true, discrepancyReason: true, feeAmount: true },
        })
      : Promise.resolve(null),
    can("deletion.read")
      ? prisma.accountDeletionRequest.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, status: true, createdAt: true, closedAt: true } })
      : Promise.resolve(null),
    prisma.organization.count({ where: { id: { not: tenantId }, name: { equals: org.name, mode: "insensitive" } } }),
  ]);

  const authors = await prisma.platformUser.findMany({
    where: { id: { in: [...new Set([...notes.map((n) => n.authorId), ...suspensions.flatMap((s) => [s.suspendedBy, s.liftedBy ?? ""])])] } },
    select: { id: true, name: true },
  });
  const authorName = new Map(authors.map((a) => [a.id, a.name]));
  const signIn = new Map(lastSignIns.map((r) => [r.actorId, r._max.occurredAt]));
  const usageByMonth = new Map(usage.map((u) => [u.month, u.documentsIssued]));
  const data = (org.profile?.data ?? {}) as { email?: unknown; phone?: unknown; province?: unknown; municipality?: unknown };
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const sub = org.subscription;

  return {
    id: org.id,
    name: org.name,
    taxId: org.profile?.taxId ?? null,
    email: text(data.email),
    phone: text(data.phone),
    place: [text(data.municipality), text(data.province)].filter(Boolean).join(", ") || null,
    createdAt: org.createdAt.toISOString(),
    sameNameCount: sameName,
    members: org.members.map((m) => ({
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      joinedAt: m.createdAt.toISOString(),
      emailVerified: m.user.emailVerified,
      twoFactorEnabled: Boolean(m.user.twoFactorEnabled),
      lastSignInAt: signIn.get(m.user.id)?.toISOString() ?? null,
    })),
    subscription: sub
      ? {
          stored: sub.status,
          status: effective(sub, now),
          planName: sub.currentContract ? (names.get(sub.currentContract.planVersion.planCode) ?? null) : null,
          trialStartedAt: sub.trialStartedAt.toISOString(),
          trialEndsAt: sub.trialEndsAt.toISOString(),
          periodEndsAt: sub.periodEndsAt?.toISOString() ?? null,
          statusChangedAt: sub.statusChangedAt.toISOString(),
        }
      : null,
    usage: months.map((month) => ({ month, documents: usageByMonth.get(month) ?? 0 })),
    suspensions: suspensions.map((s) => ({
      id: s.id,
      reason: s.reason,
      previousStatus: s.previousStatus,
      suspendedAt: s.suspendedAt.toISOString(),
      suspendedBy: authorName.get(s.suspendedBy) ?? "Conta da equipa",
      liftedAt: s.liftedAt?.toISOString() ?? null,
      liftedBy: s.liftedBy ? (authorName.get(s.liftedBy) ?? "Conta da equipa") : null,
      liftReason: s.liftReason,
      restoredStatus: s.restoredStatus,
    })),
    notes: notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt.toISOString(), author: authorName.get(n.authorId) ?? "Conta da equipa" })),
    contracts:
      contracts?.map((c) => ({
        id: c.id,
        planName: names.get(c.planVersion.planCode) ?? c.planVersion.planCode,
        duration: c.duration,
        startsAt: c.startsAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
        paidAmount: c.paidAmount.toFixed(2),
        discountAmount: c.discountAmount.toFixed(2),
        promoCode: c.promoCode,
      })) ?? null,
    payments:
      attempts?.map((a) => ({
        id: a.id,
        status: a.status,
        amount: a.amount.toFixed(2),
        fee: a.feeAmount?.toFixed(2) ?? null,
        reference: a.referenceNumber,
        createdAt: a.createdAt.toISOString(),
        discrepancyReason: a.discrepancyReason,
      })) ?? null,
    deletionRequests: deletions?.map((d) => ({ id: d.id, status: d.status, createdAt: d.createdAt.toISOString(), closedAt: d.closedAt?.toISOString() ?? null })) ?? null,
  };
}

export type CompanyFile = NonNullable<Awaited<ReturnType<typeof companyFile>>>;

/** Os últimos `count` meses no formato AAAA-MM (fuso de Luanda), do mais recente para trás. */
function lastMonths(now: Date, count: number): string[] {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

const COMPANY_LOCK_PREFIX = "company-status:";

/** Suspende a empresa (qualquer estado menos suspensa). Atómico: subscrição, suspensão e as duas auditorias. */
export async function suspendCompany(actor: Actor, tenantId: string, rawReason: unknown, now = new Date()): Promise<StoreResult> {
  const reason = cleanReason(rawReason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${COMPANY_LOCK_PREFIX + tenantId}))`;
    const sub = await tx.subscription.findUnique({ where: { tenantId }, select: { status: true, periodEndsAt: true } });
    if (!sub) return { ok: false as const, error: SUSPENSION_MESSAGES.noSubscription };
    if (sub.status === "suspended") return { ok: false as const, error: SUSPENSION_MESSAGES.alreadySuspended };
    await tx.companySuspension.create({ data: { tenantId, previousStatus: sub.status, previousPeriodEndsAt: sub.periodEndsAt, reason, suspendedBy: actor.userId, suspendedAt: now } });
    await tx.subscription.update({ where: { tenantId }, data: { status: "suspended", statusChangedAt: now } });
    // O cliente vê a mudança de estado na auditoria da empresa, sem o motivo interno.
    await tx.auditLog.create({ data: { action: "subscription.status_changed", tenantId, targetType: "subscription", targetId: tenantId, metadata: { from: sub.status, to: "suspended", reason: "platform" } } });
    await tx.platformAuditLog.create({
      data: platformAuditData({ action: "company.suspended", actorId: actor.userId, actorRole: actor.role, targetType: "company", targetId: tenantId, tenantId, reason, metadata: { before: sub.status, after: "suspended" }, ip: actor.ip, userAgent: actor.userAgent }),
    });
    return { ok: true as const };
  });
}

/** Reactiva: repõe o estado de antes (ou activa, se entrou um pagamento durante a suspensão). */
export async function reactivateCompany(actor: Actor, tenantId: string, rawReason: unknown, now = new Date()): Promise<StoreResult> {
  const reason = cleanReason(rawReason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${COMPANY_LOCK_PREFIX + tenantId}))`;
    const sub = await tx.subscription.findUnique({ where: { tenantId }, select: { status: true, periodEndsAt: true, currentContractId: true } });
    const open = await tx.companySuspension.findFirst({ where: { tenantId, liftedAt: null } });
    if (!sub || sub.status !== "suspended" || !open) return { ok: false as const, error: SUSPENSION_MESSAGES.notSuspended };
    const restored = statusAfterSuspension({
      previousStatus: open.previousStatus,
      previousPeriodEndsAt: open.previousPeriodEndsAt,
      periodEndsAt: sub.periodEndsAt,
      hasContract: Boolean(sub.currentContractId),
    });
    await tx.subscription.update({ where: { tenantId }, data: { status: restored, statusChangedAt: now } });
    await tx.companySuspension.update({ where: { id: open.id }, data: { liftedAt: now, liftedBy: actor.userId, liftReason: reason, restoredStatus: restored } });
    await tx.auditLog.create({ data: { action: "subscription.status_changed", tenantId, targetType: "subscription", targetId: tenantId, metadata: { from: "suspended", to: restored, reason: "platform" } } });
    await tx.platformAuditLog.create({
      data: platformAuditData({ action: "company.reactivated", actorId: actor.userId, actorRole: actor.role, targetType: "company", targetId: tenantId, tenantId, reason, metadata: { before: "suspended", after: restored, suspensionId: open.id }, ip: actor.ip, userAgent: actor.userAgent }),
    });
    return { ok: true as const };
  });
}

/** Termina as sessões de todas as pessoas da empresa (também noutras empresas de que façam parte). */
export async function revokeCompanySessions(actor: Actor, tenantId: string, rawReason: unknown): Promise<StoreResult & { count?: number }> {
  const reason = cleanReason(rawReason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  return prisma.$transaction(async (tx) => {
    const members = await tx.member.findMany({ where: { organizationId: tenantId }, select: { userId: true } });
    if (!members.length) return { ok: false as const, error: "Esta empresa não tem pessoas." };
    const { count } = await tx.session.deleteMany({ where: { userId: { in: members.map((m) => m.userId) } } });
    await tx.auditLog.create({ data: { action: "auth.sessions_revoked", tenantId, targetType: "organization", targetId: tenantId, metadata: { count, by: "platform" } } });
    await tx.platformAuditLog.create({
      data: platformAuditData({ action: "company.sessions_revoked", actorId: actor.userId, actorRole: actor.role, targetType: "company", targetId: tenantId, tenantId, reason, metadata: { sessions: count, people: members.length }, ip: actor.ip, userAgent: actor.userAgent }),
    });
    return { ok: true as const, count };
  });
}

export const NOTE_MAX = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nota interna (só de acrescentar). O alvo é a empresa ou um pedido de eliminação dessa empresa. */
export async function addPlatformNote(actor: Actor, input: { targetType: "company" | "deletion_request"; targetId: string; body: unknown }): Promise<StoreResult> {
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) return { ok: false, error: "Escreva a nota." };
  if (body.length > NOTE_MAX) return { ok: false, error: `A nota tem mais de ${NOTE_MAX} caracteres.` };
  if (input.targetType === "deletion_request" && !UUID.test(input.targetId)) return { ok: false, error: "Não encontrámos o que quer anotar." };
  const tenantId =
    input.targetType === "company"
      ? (await prisma.organization.findUnique({ where: { id: input.targetId }, select: { id: true } }))?.id
      : (await prisma.accountDeletionRequest.findUnique({ where: { id: input.targetId }, select: { tenantId: true } }))?.tenantId;
  if (!tenantId) return { ok: false, error: "Não encontrámos o que quer anotar." };
  await prisma.$transaction([
    prisma.platformNote.create({ data: { targetType: input.targetType, targetId: input.targetId, tenantId, authorId: actor.userId, body } }),
    prisma.platformAuditLog.create({
      data: platformAuditData({ action: "note.added", actorId: actor.userId, actorRole: actor.role, targetType: input.targetType, targetId: input.targetId, tenantId, metadata: { length: body.length }, ip: actor.ip, userAgent: actor.userAgent }),
    }),
  ]);
  return { ok: true };
}
