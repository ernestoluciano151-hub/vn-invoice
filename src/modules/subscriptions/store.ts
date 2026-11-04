/**
 * Subscrições na base de dados (docs/consolidacao/04). Só servidor; recebe sempre a empresa resolvida no
 * servidor (sessão ou tarefa da plataforma), nunca do pedido. Nenhuma função aqui activa uma subscrição nem
 * cria contratos: isso só acontece com a confirmação do pagamento pela EasyPay (Fase 5).
 */
import type { Prisma, PrismaClient } from "../../generated/prisma/client.ts";
import { loadPlans } from "../plans/catalog-store.ts";
import { DURATIONS, isPlanLimits, type Duration, type PlanLimits } from "../plans/domain/catalog.ts";
import { TRIAL_DAYS, TRIAL_PLAN_CODE } from "../plans/config/trial.ts";
import { resolveEntitlements, type Entitlements } from "./domain/entitlements.ts";
import { isSubscriptionStatus, trialEnd } from "./domain/status.ts";

type Raw = Pick<Prisma.TransactionClient, "$queryRaw">;

const isDuration = (value: unknown): value is Duration => (DURATIONS as readonly unknown[]).includes(value);

/** Limites do trial, lidos do catálogo (versão em uso do PRO). */
export async function trialLimitsFromDb(db: Pick<PrismaClient, "planVersion">): Promise<PlanLimits> {
  const limits = (await loadPlans(db)).find((p) => p.code === TRIAL_PLAN_CODE)?.limits;
  if (!limits) throw new Error(`O catálogo não tem limites para ${TRIAL_PLAN_CODE}.`);
  return limits;
}

/**
 * Garante a linha da empresa. O trial conta desde a criação da empresa e nunca reinicia: se a linha já
 * existe, fica como está. Devolve `true` quando a criou.
 */
export async function ensureSubscription(db: PrismaClient, tenantId: string): Promise<boolean> {
  if (await db.subscription.findUnique({ where: { tenantId }, select: { tenantId: true } })) return false;
  const org = await db.organization.findUnique({ where: { id: tenantId }, select: { createdAt: true } });
  if (!org) throw new Error("Empresa inexistente.");
  const created = await db.subscription.createMany({
    data: [{ tenantId, status: "trialing", trialStartedAt: org.createdAt, trialEndsAt: trialEnd(org.createdAt, TRIAL_DAYS) }],
    skipDuplicates: true,
  });
  return created.count === 1;
}

/** O que a empresa pode fazer agora (estado efectivo, limites e acessos). */
export async function loadEntitlements(db: PrismaClient, tenantId: string, now = new Date()): Promise<Entitlements> {
  await ensureSubscription(db, tenantId);
  const [sub, trialLimits] = await Promise.all([
    db.subscription.findUniqueOrThrow({ where: { tenantId }, include: { currentContract: { select: { limitsSnapshot: true, duration: true } } } }),
    trialLimitsFromDb(db),
  ]);
  if (!isSubscriptionStatus(sub.status)) throw new Error("Estado de subscrição desconhecido.");
  const snapshot = sub.currentContract?.limitsSnapshot;
  return resolveEntitlements({
    subscription: { status: sub.status, trialEndsAt: sub.trialEndsAt, periodEndsAt: sub.periodEndsAt },
    contractLimits: isPlanLimits(snapshot) ? snapshot : null,
    contractDuration: isDuration(sub.currentContract?.duration) ? sub.currentContract.duration : null,
    trialLimits,
    now,
  });
}

/**
 * Gasta um lugar da quota do mês, na transacção da emissão. Atómico: com emissões ao mesmo tempo, a linha
 * fica bloqueada e a condição volta a ser lida, por isso nunca se passa do limite. `false` = sem lugar.
 */
export async function consumeDocumentQuota(tx: Raw, tenantId: string, month: string, limit: number): Promise<boolean> {
  const rows = await tx.$queryRaw<{ documents_issued: number }[]>`
    INSERT INTO "usage_counters" ("tenant_id", "month", "documents_issued") VALUES (${tenantId}, ${month}, 1)
    ON CONFLICT ("tenant_id", "month") DO UPDATE SET "documents_issued" = "usage_counters"."documents_issued" + 1
    WHERE "usage_counters"."documents_issued" < ${limit}
    RETURNING "documents_issued"`;
  return rows.length === 1;
}

export async function documentsIssuedIn(db: Pick<PrismaClient, "usageCounter">, tenantId: string, month: string): Promise<number> {
  const row = await db.usageCounter.findUnique({ where: { tenantId_month: { tenantId, month } }, select: { documentsIssued: true } });
  return row?.documentsIssued ?? 0;
}

export const normalizeTaxId = (taxId: string) => taxId.trim().toUpperCase();

/**
 * Um trial por NIF (D-08). O primeiro a gravar um NIF fica com ele; se o NIF já pertence a outra empresa,
 * o trial desta termina agora (sem tocar em subscrições pagas). Devolve `true` quando terminou um trial.
 */
export async function claimTrialTaxId(db: PrismaClient, tenantId: string, taxId: string, now = new Date()): Promise<boolean> {
  const key = normalizeTaxId(taxId);
  if (!key) return false;
  await db.trialClaim.createMany({ data: [{ taxId: key, tenantId }], skipDuplicates: true });
  const claim = await db.trialClaim.findUniqueOrThrow({ where: { taxId: key }, select: { tenantId: true } });
  if (claim.tenantId === tenantId) return false;
  await ensureSubscription(db, tenantId);
  // O fim só pode chegar mais cedo (trigger): se o trial já tinha passado, fica a data que tinha.
  const ended = await db.$executeRaw`
    UPDATE "subscriptions" SET "status" = 'expired', "trial_ends_at" = LEAST("trial_ends_at", ${now}), "status_changed_at" = ${now}
    WHERE "tenant_id" = ${tenantId} AND "status" = 'trialing'`;
  return ended === 1;
}
