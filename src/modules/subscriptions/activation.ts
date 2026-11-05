/**
 * Activação de um pedido de plano pago (Fase 5, doc. 04 §6 e doc. 05 §9). Só o módulo de pagamentos a chama,
 * e só depois de a cobrança ter sido reconsultada na API da EasyPay com `Success`, o mesmo valor e o mesmo
 * identificador (verify-charge.ts). Não há nenhum caminho manual até aqui (D-06).
 *
 * Idempotente: o contrato tem `payment_id` único, por isso o mesmo pagamento nunca cria dois contratos nem
 * estende o período duas vezes, nem com webhooks repetidos nem com a reconsulta ao mesmo tempo.
 */
import Decimal from "decimal.js";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { DURATIONS, type Duration } from "../plans/domain/catalog.ts";
import { SETTLEMENT_GRACE_MINUTES } from "./config/policy.ts";
import { contractPeriod, effectiveOrderStatus, type OrderKind, type OrderStatus } from "./domain/orders.ts";
import { isSubscriptionStatus } from "./domain/status.ts";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

const isDuration = (value: unknown): value is Duration => (DURATIONS as readonly unknown[]).includes(value);

export type ActivationResult =
  | { ok: true; contractId: string; created: boolean; startsAt: Date; endsAt: Date }
  /** O pedido já não estava por pagar (cancelado, expirado ou de outra empresa): vai para revisão. */
  | { ok: false; reason: "order_not_payable" | "amount_mismatch" };

/**
 * Corre dentro da transacção do pagamento. `paymentId` é o identificador da tentativa de pagamento.
 * Compra e upgrade começam no pagamento (o trial acaba aí); a renovação começa no fim do período em vigor.
 */
export async function activatePaidOrder(
  tx: Tx,
  input: {
    tenantId: string;
    orderId: string;
    paymentId: string;
    paidAmount: string;
    /** Quando a confirmação chegou: o contrato de compra ou upgrade começa aqui. */
    paidAt: Date;
    /** Pago por referência: a AppyPay só aceita o pagamento dentro da validade da referência, que é a do pedido. */
    byReference?: boolean;
  },
): Promise<ActivationResult> {
  const existing = await tx.subscriptionContract.findUnique({ where: { paymentId: input.paymentId }, select: { id: true, startsAt: true, endsAt: true } });
  if (existing) return { ok: true, contractId: existing.id, created: false, startsAt: existing.startsAt, endsAt: existing.endsAt };

  // Bloqueia o pedido e a subscrição: dois pagamentos do mesmo pedido esperam um pelo outro.
  await tx.$queryRaw`SELECT 1 FROM "subscription_orders" WHERE "id" = ${input.orderId}::uuid AND "tenant_id" = ${input.tenantId} FOR UPDATE`;
  await tx.$queryRaw`SELECT 1 FROM "subscriptions" WHERE "tenant_id" = ${input.tenantId} FOR UPDATE`;

  const order = await tx.subscriptionOrder.findFirst({
    where: { id: input.orderId, tenantId: input.tenantId },
    include: { planVersion: { select: { limits: true, features: true } }, promoCode: { select: { code: true } } },
  });
  if (!order || effectiveOrderStatus({ status: order.status as OrderStatus, expiresAt: order.expiresAt }, onTimeAt(order, input)) !== "pending") {
    return { ok: false, reason: "order_not_payable" };
  }
  if (!order.amountDue.equals(new Decimal(input.paidAmount))) return { ok: false, reason: "amount_mismatch" };
  if (!isDuration(order.duration)) throw new Error("Duração do pedido desconhecida.");

  const sub = await tx.subscription.findUniqueOrThrow({ where: { tenantId: input.tenantId } });
  if (!isSubscriptionStatus(sub.status)) throw new Error("Estado de subscrição desconhecido.");
  const kind = order.kind as OrderKind;
  const { startsAt, endsAt } = contractPeriod({ kind, duration: order.duration, paidAt: input.paidAt, periodEndsAt: sub.periodEndsAt });

  const contract = await tx.subscriptionContract.create({
    data: {
      tenantId: input.tenantId,
      planVersionId: order.planVersionId,
      duration: order.duration,
      baseAmount: order.baseAmount,
      discountAmount: order.daysDiscount.plus(order.promoDiscount),
      promoCode: order.promoCode?.code ?? null,
      paidAmount: order.amountDue,
      limitsSnapshot: order.planVersion.limits ?? {},
      featuresSnapshot: order.planVersion.features ?? [],
      startsAt,
      endsAt,
      paymentId: input.paymentId,
    },
    select: { id: true },
  });
  await tx.subscriptionOrder.update({ where: { id: order.id }, data: { status: "paid", closedAt: input.paidAt } });

  // Uma renovação paga antes do fim continua no contrato actual até ao dia em que o novo começa
  // (switchStartedContracts); só o fim do período avança já.
  const startsNow = startsAt.getTime() <= input.paidAt.getTime();
  await tx.subscription.update({
    where: { tenantId: input.tenantId },
    data: {
      // Uma conta suspensa pela equipa continua suspensa: o pagamento fica, a decisão é da equipa (doc. 03).
      ...(sub.status === "suspended" ? {} : { status: "active", statusChangedAt: input.paidAt }),
      periodEndsAt: endsAt,
      ...(startsNow ? { currentContractId: contract.id } : {}),
      // Quem paga durante o trial passa logo para o plano: o trial acaba no pagamento (só pode chegar mais cedo).
      ...(sub.trialEndsAt > input.paidAt ? { trialEndsAt: input.paidAt } : {}),
    },
  });
  return { ok: true, contractId: contract.id, created: true, startsAt, endsAt };
}

/**
 * Momento em que se verifica se o pedido ainda estava por pagar. Uma referência paga perto do fim do prazo pode
 * só ser confirmada (webhook ou reconsulta) uns minutos depois; como a AppyPay já não aceita pagamentos depois
 * da validade, um pagamento dela confirmado dentro da margem foi feito a tempo. O pedido tem de continuar por
 * pagar na base (a expiração espera pela margem, orders-store.ts).
 */
function onTimeAt(order: { status: string; expiresAt: Date }, input: { paidAt: Date; byReference?: boolean }): Date {
  const graceEnds = order.expiresAt.getTime() + SETTLEMENT_GRACE_MINUTES * 60_000;
  if (input.byReference && order.status === "pending" && input.paidAt >= order.expiresAt && input.paidAt.getTime() < graceEnds) {
    return new Date(order.expiresAt.getTime() - 1);
  }
  return input.paidAt;
}

/**
 * Renovações pagas antes do fim: quando o novo contrato começa, passa a ser o contrato em vigor (limites e
 * duração). Idempotente; corre na tarefa agendada das subscrições.
 */
export async function switchStartedContracts(db: PrismaClient, now: Date): Promise<number> {
  // O contrato mais recente que já começou e ainda não acabou, quando não é o que está em vigor.
  const rows = await db.$queryRaw<{ tenant_id: string; contract_id: string; current_id: string | null }[]>`
    SELECT x."tenant_id", x."contract_id", s."current_contract_id" AS current_id
    FROM (
      SELECT DISTINCT ON (c."tenant_id") c."tenant_id", c."id" AS contract_id
      FROM "subscription_contracts" c
      WHERE c."starts_at" <= ${now} AND c."ends_at" > ${now}
      ORDER BY c."tenant_id", c."starts_at" DESC
    ) x
    JOIN "subscriptions" s ON s."tenant_id" = x."tenant_id"
    WHERE s."current_contract_id" IS DISTINCT FROM x."contract_id"`;
  let switched = 0;
  for (const row of rows) {
    // Condicional ao que se leu: duas voltas ao mesmo tempo não trocam duas vezes.
    const { count } = await db.subscription.updateMany({
      where: { tenantId: row.tenant_id, currentContractId: row.current_id },
      data: { currentContractId: row.contract_id },
    });
    switched += count;
  }
  return switched;
}
