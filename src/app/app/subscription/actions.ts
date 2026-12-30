"use server";

/**
 * Pedidos de plano da empresa activa (doc. 04 §6). Só o proprietário (`subscription:change_plan`) e só pela
 * guarda `tenantAction`, que deixa a subscrição aberta com a conta pausada para se poder regularizar. O valor
 * é sempre calculado no servidor; o cliente só diz o plano, a duração e, se tiver, o código promocional.
 */
import { refresh } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { recordAudit } from "@/modules/audit/recorder";
import type { OrderQuote, OrderStatus } from "@/modules/subscriptions/domain/orders";
import type { SubscriptionStatus } from "@/modules/subscriptions/domain/status";
import { cancelOrder, ORDER_HAS_REFERENCE, orderStatus, placeOrder, quoteFor, type OrderInput } from "@/modules/subscriptions/orders-store";
import { ensureSubscription } from "@/modules/subscriptions/store";
import { paymentProvider, reportReferenceOutcome } from "@/lib/server/payments";
import { PAYMENTS_UNAVAILABLE } from "@/modules/payments/domain/messages";
import { paymentErrorSummary } from "@/modules/payments/domain/error-summary";
import { providerFailure } from "@/modules/payments/domain/incident";
import { ensureReference, openAttempt, PAYMENT_MESSAGES, type AttemptView } from "@/modules/payments/store";

export type OrderQuoteView = OrderQuote & { planName: string; status: SubscriptionStatus; periodEndsAt: string | null };

export async function quoteSubscriptionOrder(input: OrderInput): Promise<ActionResult<OrderQuoteView>> {
  const guard = await tenantAction("subscription", "change_plan");
  if (!guard.ok) return guard;
  const { tenantId, entitlements } = guard.value;
  await ensureSubscription(prisma, tenantId);
  const result = await quoteFor(prisma, tenantId, input, new Date());
  if (!result.ok) return failure(result.error);
  return ok({
    ...result.quote,
    planName: result.planName,
    status: entitlements.status,
    periodEndsAt: entitlements.periodEndsAt?.toISOString() ?? null,
  });
}

/**
 * «Gerar referência»: grava o pedido e gera logo a referência na EasyPay (decidido pelo responsável a
 * 04/11/2026: a referência nasce quando o cliente escolhe o plano; por agora só há pagamento por referência).
 * Sem a EasyPay ligada não se faz pedido nenhum. Se a referência falhar, o pedido é cancelado (ainda não tem
 * cobrança) e nada fica a meio.
 */
export async function placeSubscriptionOrder(input: OrderInput): Promise<ActionResult<{ orderId: string }>> {
  const guard = await tenantAction("subscription", "change_plan");
  if (!guard.ok) return guard;
  const { tenantId, userId } = guard.value;
  const provider = paymentProvider();
  if (!provider) return failure(PAYMENTS_UNAVAILABLE);
  const result = await placeOrder(prisma, tenantId, userId, input);
  if (!result.ok) return failure(result.error);
  for (const id of result.expired) {
    await recordAudit({ action: "subscription.order_expired", tenantId, targetType: "subscription_order", targetId: id });
  }
  const { quote, orderId } = result;
  await recordAudit({
    action: "subscription.order_created",
    tenantId,
    actorId: userId,
    targetType: "subscription_order",
    targetId: orderId,
    metadata: {
      kind: quote.kind,
      plan: quote.planCode,
      duration: quote.duration,
      baseAmount: quote.baseAmount,
      daysDiscount: quote.daysDiscount,
      promoCode: quote.promo?.code ?? null,
      promoDiscount: quote.promoDiscount,
      amountDue: quote.amountDue,
    },
  });

  const reference = await referenceFor(tenantId, userId, orderId, provider);
  if (!reference.ok) {
    // Sem referência, o pedido não serve para nada: cancela-se (sem cobrança na EasyPay, cancelar é permitido).
    if ((await cancelOrder(prisma, tenantId, orderId)) === true) {
      await recordAudit({ action: "subscription.order_cancelled", tenantId, actorId: userId, targetType: "subscription_order", targetId: orderId, metadata: { reason: "reference_failed" } });
    }
    refresh();
    return failure(reference.error);
  }
  // A página da subscrição volta a ler o pedido e a referência no servidor, na resposta desta acção.
  refresh();
  return ok({ orderId });
}

async function referenceFor(
  tenantId: string,
  userId: string,
  orderId: string,
  provider: NonNullable<ReturnType<typeof paymentProvider>>,
): Promise<{ ok: true; attempt: AttemptView } | { ok: false; error: string }> {
  const opened = await openAttempt(prisma, { tenantId, orderId, userId, channel: "reference" });
  if (!opened.ok) return opened;
  if (opened.created) {
    await recordAudit({ action: "payment.attempt_created", tenantId, actorId: userId, targetType: "payment_attempt", targetId: opened.attempt.id, metadata: { channel: "reference", amount: opened.attempt.amount } });
  }
  try {
    const attempt = await ensureReference(prisma, provider, { tenantId, attemptId: opened.attempt.id, description: "Subscricao VN INVOICE" });
    if (!attempt.reference) return { ok: false, error: PAYMENT_MESSAGES.referenceFailed };
    await recordAudit({ action: "payment.reference_created", tenantId, actorId: userId, targetType: "payment_attempt", targetId: attempt.id });
    after(() => reportReferenceOutcome(null));
    return { ok: true, attempt };
  } catch (error) {
    console.error(`[pagamentos] referência falhou: ${paymentErrorSummary(error)}`);
    if (!providerFailure(error)) return { ok: false, error: PAYMENT_MESSAGES.referenceFailed };
    // Falha da EasyPay: a equipa é avisada depois da resposta (docs/infra/plano-alerta-pagamentos.md).
    after(() => reportReferenceOutcome(error));
    return { ok: false, error: PAYMENT_MESSAGES.providerDown };
  }
}

export async function cancelSubscriptionOrder(orderId: string): Promise<ActionResult> {
  const guard = await tenantAction("subscription", "change_plan");
  if (!guard.ok) return guard;
  const { tenantId, userId } = guard.value;
  const id = String(orderId);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return failure("Este pedido já não está por pagar.");
  const cancelled = await cancelOrder(prisma, tenantId, id);
  if (cancelled === ORDER_HAS_REFERENCE) return failure(ORDER_HAS_REFERENCE);
  if (!cancelled) return failure("Este pedido já não está por pagar.");
  await recordAudit({ action: "subscription.order_cancelled", tenantId, actorId: userId, targetType: "subscription_order", targetId: id });
  refresh();
  return ok(undefined);
}

/**
 * Estado do pedido por pagar, para a página saber quando o pagamento chegou sem se recarregar toda. Qualquer
 * membro que vê a subscrição pode perguntar; a empresa vem da sessão e um pedido de outra empresa não existe.
 * Só lê: quem confirma o pagamento é o servidor, pelo aviso da EasyPay verificado na API.
 */
export async function subscriptionOrderStatus(orderId: string): Promise<ActionResult<OrderStatus>> {
  const guard = await tenantAction("subscription", "view");
  if (!guard.ok) return guard;
  const id = String(orderId);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return failure("Este pedido não existe.");
  const status = await orderStatus(prisma, guard.value.tenantId, id);
  return status ? ok(status) : failure("Este pedido não existe.");
}
