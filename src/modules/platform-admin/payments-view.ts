import { prisma } from "@/lib/server/prisma";

/**
 * Pagamentos no backoffice (doc. 03 §3.2): só leitura e reconsulta. Não existe nenhuma forma de marcar um
 * pagamento como pago (D-06): a activação é só automática, quando a API da EasyPay confirma a cobrança.
 */
export const PAYMENT_FILTERS = ["all", "pending", "discrepancy", "paid", "expired", "failed"] as const;
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number];

export function isPaymentFilter(value: unknown): value is PaymentFilter {
  return typeof value === "string" && (PAYMENT_FILTERS as readonly string[]).includes(value);
}

export async function listPayments(filter: PaymentFilter) {
  const rows = await prisma.paymentAttempt.findMany({
    where: filter === "all" ? {} : { status: filter },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      status: true,
      amount: true,
      feeAmount: true,
      referenceNumber: true,
      referenceEntity: true,
      discrepancyReason: true,
      createdAt: true,
      checkedAt: true,
      closedAt: true,
      tenant: { select: { id: true, name: true } },
      order: { select: { kind: true, duration: true, expiresAt: true, planVersion: { select: { planCode: true } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    amount: r.amount.toFixed(2),
    fee: r.feeAmount?.toFixed(2) ?? null,
    reference: r.referenceNumber,
    entity: r.referenceEntity,
    discrepancyReason: r.discrepancyReason,
    createdAt: r.createdAt.toISOString(),
    checkedAt: r.checkedAt?.toISOString() ?? null,
    closedAt: r.closedAt?.toISOString() ?? null,
    expiresAt: r.order.expiresAt.toISOString(),
    plan: r.order.planVersion.planCode,
    duration: r.order.duration,
    tenantId: r.tenant.id,
    tenantName: r.tenant.name,
  }));
}
