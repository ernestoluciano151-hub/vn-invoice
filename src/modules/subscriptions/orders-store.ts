/**
 * Pedidos de plano na base de dados (docs/consolidacao/04 §6). Só servidor; a empresa vem sempre da sessão.
 * Calcula e grava o pedido com o preço do dia e os descontos congelados. Nada aqui marca um pedido como pago
 * nem cria contratos: isso só acontece com o pagamento recebido pela EasyPay e verificado na API (Fase 5).
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { loadPlans } from "../plans/catalog-store.ts";
import { ALLOWED_DURATIONS, DURATIONS, type Duration, type PlanCode } from "../plans/domain/catalog.ts";
import { effectiveStatus, isSubscriptionStatus } from "./domain/status.ts";
import {
  ORDER_MESSAGES,
  effectiveOrderStatus,
  isSelfServicePlan,
  normalizePromoCode,
  orderExpiresAt,
  orderKind,
  promoRefusal,
  quoteOrder,
  type CurrentContract,
  type OrderKind,
  type OrderQuote,
  type OrderStatus,
  type PromoRule,
} from "./domain/orders.ts";
import { SETTLEMENT_GRACE_MINUTES } from "./config/policy.ts";
import { ensureSubscription } from "./store.ts";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
type Db = PrismaClient | Tx;

const isDuration = (value: unknown): value is Duration => (DURATIONS as readonly unknown[]).includes(value);

export type OrderInput = { planCode: unknown; duration: unknown; promoCode?: unknown };
export type QuoteResult = { ok: true; quote: OrderQuote; planVersionId: string; planName: string } | { ok: false; error: string };

/** Pedido por pagar, como o vê a página da subscrição. */
export type PendingOrder = {
  id: string;
  kind: OrderKind;
  planName: string;
  duration: Duration;
  baseAmount: string;
  daysDiscount: string;
  remainingDays: number | null;
  promoCode: string | null;
  promoPercent: number | null;
  promoDiscount: string;
  amountDue: string;
  expiresAt: string;
  createdAt: string;
};

/** Pedido calculado no servidor; o cliente só diz o plano, a duração e, se tiver, o código. */
export async function quoteFor(db: Db, tenantId: string, input: OrderInput, now: Date, opts: { lockPromo?: boolean } = {}): Promise<QuoteResult> {
  const planCode = input?.planCode;
  const duration = input?.duration;
  if (planCode === "ENTERPRISE") return { ok: false, error: ORDER_MESSAGES.enterprise };
  if (!isSelfServicePlan(planCode) || !isDuration(duration) || !ALLOWED_DURATIONS[planCode].includes(duration)) {
    return { ok: false, error: ORDER_MESSAGES.notForSale };
  }

  const sub = await db.subscription.findUniqueOrThrow({
    where: { tenantId },
    include: { currentContract: { include: { planVersion: { select: { planCode: true } } } } },
  });
  if (!isSubscriptionStatus(sub.status)) throw new Error("Estado de subscrição desconhecido.");
  const status = effectiveStatus({ status: sub.status, trialEndsAt: sub.trialEndsAt, periodEndsAt: sub.periodEndsAt }, now);
  const c = sub.currentContract;
  const current: CurrentContract | null =
    c && isDuration(c.duration)
      ? { id: c.id, planCode: c.planVersion.planCode as PlanCode, duration: c.duration, startsAt: c.startsAt, endsAt: c.endsAt, paidAmount: c.paidAmount.toFixed(2) }
      : null;

  const kind = orderKind({ status, current, target: { planCode, duration } });
  if (!kind.ok) return kind;

  // Só se vende sobre uma versão publicada: o rascunho do catálogo nunca chega a um pedido.
  const plan = (await loadPlans(db, tenantId, { forSale: true })).find((p) => p.code === planCode);
  const price = plan?.prices[duration];
  if (!plan || plan.status !== "published" || !price) return { ok: false, error: ORDER_MESSAGES.notForSale };

  let promo: PromoRule | null = null;
  const code = normalizePromoCode(input?.promoCode);
  if (code) {
    if (opts.lockPromo) {
      // Dentro da transacção do pedido: dois pedidos com o mesmo código esperam um pelo outro.
      await (db as Tx).$queryRaw`SELECT 1 FROM "promo_codes" WHERE "code" = ${code} FOR UPDATE`;
    }
    const row = await db.promoCode.findUnique({ where: { code } });
    const [uses, usesByTenant, contracts] = row
      ? await Promise.all([
          countPromoUses(db, row.id, now),
          countPromoUses(db, row.id, now, tenantId),
          db.subscriptionContract.count({ where: { tenantId } }),
        ])
      : [0, 0, 0];
    const refusal = promoRefusal(row, { now, kind: kind.kind, planCode, duration, firstPurchase: contracts === 0, uses, usesByTenant });
    if (refusal) return { ok: false, error: refusal };
    promo = row;
  }

  const quoted = quoteOrder({ kind: kind.kind, status, planCode, duration, price, current, promo, now });
  if (!quoted.ok) return quoted;
  return { ok: true, quote: quoted.quote, planVersionId: plan.versionId, planName: plan.name };
}

/** Utilizações de um código: pedidos pagos e pedidos por pagar ainda dentro do prazo (reservados). */
async function countPromoUses(db: Db, promoCodeId: string, now: Date, tenantId?: string): Promise<number> {
  return db.subscriptionOrder.count({
    where: {
      promoCodeId,
      ...(tenantId ? { tenantId } : {}),
      OR: [{ status: "paid" }, { status: "pending", expiresAt: { gt: now } }],
    },
  });
}

/**
 * Grava o pedido. Numa só transacção: expira o pedido antigo desta empresa que já passou do prazo, volta a
 * calcular tudo com o código bloqueado e insere. Um pedido por pagar de cada vez (índice único).
 */
export async function placeOrder(
  db: PrismaClient,
  tenantId: string,
  userId: string,
  input: OrderInput,
  now = new Date(),
): Promise<{ ok: true; orderId: string; quote: OrderQuote; expired: string[] } | { ok: false; error: string }> {
  await ensureSubscription(db, tenantId);
  try {
    return await db.$transaction(async (tx) => {
      const expired = await expireOrders(tx, now, tenantId);
      const open = await tx.subscriptionOrder.findFirst({ where: { tenantId, status: "pending" }, select: { expiresAt: true } });
      if (open) return { ok: false as const, error: open.expiresAt <= now ? ORDER_MESSAGES.confirmingPrevious : ORDER_MESSAGES.pendingExists };
      const result = await quoteFor(tx, tenantId, input, now, { lockPromo: true });
      if (!result.ok) return result;
      const { quote } = result;
      const sub = await tx.subscription.findUniqueOrThrow({ where: { tenantId }, select: { periodEndsAt: true } });
      const order = await tx.subscriptionOrder.create({
        data: {
          tenantId,
          kind: quote.kind,
          planVersionId: result.planVersionId,
          duration: quote.duration,
          baseAmount: quote.baseAmount,
          daysDiscount: quote.daysDiscount,
          remainingDays: quote.remainingDays,
          totalDays: quote.totalDays,
          currentContractId: quote.currentContractId,
          promoCodeId: quote.promo?.id ?? null,
          promoPercent: quote.promo?.percent ?? null,
          promoDiscount: quote.promoDiscount,
          amountDue: quote.amountDue,
          expiresAt: orderExpiresAt(quote.kind, now, sub.periodEndsAt),
          createdBy: userId,
        },
        select: { id: true },
      });
      return { ok: true as const, orderId: order.id, quote, expired: expired.map((e) => e.id) };
    });
  } catch (error) {
    // Dois pedidos ao mesmo tempo: o índice único deixa passar só um.
    if ((error as { code?: string })?.code === "P2002") return { ok: false, error: ORDER_MESSAGES.pendingExists };
    throw error;
  }
}

export const ORDER_HAS_REFERENCE =
  "Este pedido já tem uma referência de pagamento gerada. Para não pagar um pedido cancelado, espere que o prazo acabe ou pague a referência.";

/**
 * Cancela o pedido por pagar desta empresa. Recusa quando já há uma referência ou cobrança na EasyPay por pagar:
 * pagá-la depois do cancelamento não activava nada. `false` quando não havia nenhum com este id por pagar.
 */
export async function cancelOrder(db: PrismaClient, tenantId: string, orderId: string, now = new Date()): Promise<boolean | typeof ORDER_HAS_REFERENCE> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "subscription_orders" WHERE "id" = ${orderId}::uuid AND "tenant_id" = ${tenantId} FOR UPDATE`;
    const charged = await tx.paymentAttempt.count({
      where: { orderId, tenantId, status: "pending", OR: [{ providerChargeId: { not: null } }, { referenceNumber: { not: null } }] },
    });
    if (charged) return ORDER_HAS_REFERENCE;
    const { count } = await tx.subscriptionOrder.updateMany({
      where: { id: orderId, tenantId, status: "pending", expiresAt: { gt: now } },
      data: { status: "cancelled", closedAt: now },
    });
    if (count === 1) {
      // A tentativa sem cobrança na EasyPay fecha com o pedido.
      await tx.paymentAttempt.updateMany({ where: { orderId, tenantId, status: "pending" }, data: { status: "expired", closedAt: now } });
    }
    return count === 1;
  });
}

/** Pedido por pagar desta empresa, se houver e ainda estiver no prazo. */
export async function pendingOrder(db: PrismaClient, tenantId: string, now = new Date()): Promise<PendingOrder | null> {
  const row = await db.subscriptionOrder.findFirst({
    where: { tenantId, status: "pending" },
    include: { planVersion: { select: { plan: { select: { name: true } } } }, promoCode: { select: { code: true } } },
  });
  if (!row || effectiveOrderStatus({ status: row.status as OrderStatus, expiresAt: row.expiresAt }, now) !== "pending") return null;
  return {
    id: row.id,
    kind: row.kind as OrderKind,
    planName: row.planVersion.plan.name,
    duration: row.duration as Duration,
    baseAmount: row.baseAmount.toFixed(2),
    daysDiscount: row.daysDiscount.toFixed(2),
    remainingDays: row.remainingDays,
    promoCode: row.promoCode?.code ?? null,
    promoPercent: row.promoPercent,
    promoDiscount: row.promoDiscount.toFixed(2),
    amountDue: row.amountDue.toFixed(2),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Estado de um pedido desta empresa, para a página saber, sem se recarregar toda, quando o pagamento chegou.
 * Lê só o estado (um registo, pela chave e pela empresa da sessão); um pedido de outra empresa é `null`.
 */
export async function orderStatus(db: PrismaClient, tenantId: string, orderId: string, now = new Date()): Promise<OrderStatus | null> {
  const row = await db.subscriptionOrder.findFirst({ where: { id: orderId, tenantId }, select: { status: true, expiresAt: true } });
  return row ? effectiveOrderStatus({ status: row.status as OrderStatus, expiresAt: row.expiresAt }, now) : null;
}

/**
 * Pedidos por pagar que passaram do prazo passam a expirados (condicional: cada um uma só vez). Um pedido com
 * referência na EasyPay ainda por fechar espera a margem de confirmação (SETTLEMENT_GRACE_MINUTES): um pagamento
 * feito no último minuto pode só ser confirmado depois do prazo.
 */
export async function expireOrders(db: Db, now: Date, tenantId?: string): Promise<{ id: string; tenantId: string }[]> {
  const settled = new Date(now.getTime() - SETTLEMENT_GRACE_MINUTES * 60_000);
  const rows = await db.$queryRaw<{ id: string; tenant_id: string }[]>`
    UPDATE "subscription_orders" o SET "status" = 'expired', "closed_at" = ${now}
    WHERE o."status" = 'pending' AND o."expires_at" <= ${now} AND (${tenantId ?? null}::text IS NULL OR o."tenant_id" = ${tenantId ?? null})
      AND (o."expires_at" <= ${settled} OR NOT EXISTS (
        SELECT 1 FROM "payment_attempts" a WHERE a."order_id" = o."id" AND a."status" = 'pending' AND a."provider_charge_id" IS NOT NULL))
    RETURNING o."id", o."tenant_id"`;
  return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
}
