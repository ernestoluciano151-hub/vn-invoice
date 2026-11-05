import { prisma } from "@/lib/server/prisma";
import { paymentChannels } from "@/lib/server/payments";
import { TRIAL_DAYS } from "@/modules/plans/config/trial";
import {
  GRACE_DAYS,
  ORDER_VALID_HOURS,
  PROMO_PERCENTS,
  RENEWAL_NOTICE_DAYS,
  SETTLEMENT_GRACE_MINUTES,
  TRIAL_NOTICE_DAYS,
} from "@/modules/subscriptions/config/policy";
import { TERMS_UPDATED_AT, TERMS_VERSION } from "@/modules/terms/domain/terms";
import { platformAuditData } from "./audit";
import type { PlatformRole } from "./domain/permissions";
import { validatePromo, type PromoInput } from "./domain/promo";
import { cleanReason, TEAM_MESSAGES } from "./domain/team";

/**
 * Gestão comercial no backoffice (doc. 03 §3.4): catálogo sem edição (as versões de plano decidem-se fora daqui;
 * publicar um rascunho está em plan-publish.ts, D-04), códigos promocionais (só o PLATFORM_ADMIN cria e desactiva) e a página de lembrete com as regras em vigor,
 * lidas das mesmas constantes que o servidor aplica, nunca escritas à mão.
 */
export type Actor = { userId: string; role: PlatformRole; ip: string | null; userAgent: string | null };

const PLAN_ORDER = ["START", "ESSENCIAL", "PRO", "MAX", "ENTERPRISE"];

export async function catalogView() {
  const versions = await prisma.planVersion.findMany({
    orderBy: [{ planCode: "asc" }, { version: "desc" }],
    select: {
      id: true,
      planCode: true,
      version: true,
      status: true,
      tenantId: true,
      limits: true,
      decidedAt: true,
      publishedAt: true,
      plan: { select: { name: true, public: true } },
      tenant: { select: { name: true } },
      prices: { select: { duration: true, amount: true } },
    },
  });
  const rank = (code: string) => {
    const i = PLAN_ORDER.indexOf(code);
    return i === -1 ? PLAN_ORDER.length : i;
  };
  versions.sort((a, b) => rank(a.planCode) - rank(b.planCode));
  return versions.map((v) => ({
    id: v.id,
    planCode: v.planCode,
    planName: v.plan.name,
    version: v.version,
    status: v.status,
    privateFor: v.tenant?.name ?? null,
    limits: v.limits as { users?: number; documentsPerMonth?: number } | null,
    decidedAt: v.decidedAt,
    publishedAt: v.publishedAt?.toISOString() ?? null,
    prices: v.prices.map((p) => ({ duration: p.duration, amount: p.amount.toFixed(2) })),
  }));
}

export async function promoView(now = new Date()) {
  const codes = await prisma.promoCode.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const uses = await prisma.subscriptionOrder.groupBy({
    by: ["promoCodeId"],
    where: { promoCodeId: { in: codes.map((c) => c.id) }, OR: [{ status: "paid" }, { status: "pending", expiresAt: { gt: now } }] },
    _count: { _all: true },
  });
  const used = new Map(uses.map((u) => [u.promoCodeId, u._count._all]));
  return codes.map((c) => {
    const count = used.get(c.id) ?? 0;
    const state = !c.active ? "inactive" : now < c.validFrom ? "scheduled" : now >= c.validUntil ? "ended" : count >= c.maxUses ? "exhausted" : "running";
    return {
      id: c.id,
      code: c.code,
      percent: c.percent,
      validFrom: c.validFrom.toISOString(),
      validUntil: c.validUntil.toISOString(),
      maxUses: c.maxUses,
      maxUsesPerTenant: c.maxUsesPerTenant,
      used: count,
      remaining: Math.max(0, c.maxUses - count),
      firstPurchaseOnly: c.firstPurchaseOnly,
      planCodes: c.planCodes,
      durations: c.durations,
      state,
    };
  });
}

export type PromoRow = Awaited<ReturnType<typeof promoView>>[number];

export async function createPromo(actor: Actor, input: PromoInput, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const checked = validatePromo(input, now);
  if (!checked.ok) return checked;
  const data = checked.data;
  try {
    await prisma.$transaction(async (tx) => {
      const promo = await tx.promoCode.create({ data: { ...data, createdBy: actor.userId } });
      await tx.platformAuditLog.create({
        data: platformAuditData({ action: "promo.created", actorId: actor.userId, actorRole: actor.role, targetType: "promo_code", targetId: promo.id, metadata: { ...data, validFrom: data.validFrom.toISOString(), validUntil: data.validUntil.toISOString() }, ip: actor.ip, userAgent: actor.userAgent }),
      });
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { ok: false, error: "Já existe um código com este nome." };
    throw error;
  }
  return { ok: true };
}

export async function deactivatePromo(actor: Actor, id: string, rawReason: unknown, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const reason = cleanReason(rawReason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Este código não existe." };
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.promoCode.updateMany({ where: { id, active: true }, data: { active: false, deactivatedAt: now, deactivatedBy: actor.userId } });
    if (!count) return { ok: false as const, error: "Este código já está desactivado ou não existe." };
    await tx.platformAuditLog.create({ data: platformAuditData({ action: "promo.deactivated", actorId: actor.userId, actorRole: actor.role, targetType: "promo_code", targetId: id, reason, ip: actor.ip, userAgent: actor.userAgent }) });
    return { ok: true as const };
  });
}

/** O que está em vigor, tal como o servidor aplica (doc. 03 §3.4, pedido do responsável a 03/11/2026). */
export function commercialSettings() {
  return {
    trialDays: TRIAL_DAYS,
    trialNoticeDays: [...TRIAL_NOTICE_DAYS],
    paymentWindowHours: ORDER_VALID_HOURS,
    settlementGraceMinutes: SETTLEMENT_GRACE_MINUTES,
    graceDays: GRACE_DAYS,
    renewalNoticeDays: { monthly: [...RENEWAL_NOTICE_DAYS.MONTHLY], longer: [...RENEWAL_NOTICE_DAYS.LONGER] },
    promoPercents: [...PROMO_PERCENTS],
    termsVersion: TERMS_VERSION,
    termsUpdatedAt: TERMS_UPDATED_AT,
    referencePayments: paymentChannels().reference,
  };
}
