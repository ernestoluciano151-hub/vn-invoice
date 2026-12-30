/**
 * Pagamentos dos pedidos de plano na base de dados (Fase 5, D-06, doc. 05 §9). Só servidor.
 *
 * - O valor e o `merchantTransactionId` são sempre do servidor (pedido congelado).
 * - O webhook regista-se primeiro e só diz que cobrança reconsultar; a decisão vem da API (verify-charge.ts).
 * - Activar é idempotente e exclusivo: a tentativa fica bloqueada (`FOR UPDATE`) durante a decisão e o contrato
 *   tem `payment_id` único.
 * - Nenhuma função aqui aceita «pago» vindo de uma pessoa: não há confirmação manual.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import type { AuditEntry } from "../audit/domain/audit-entry.ts";
import { effectiveOrderStatus, type OrderStatus } from "../subscriptions/domain/orders.ts";
import { activatePaidOrder } from "../subscriptions/activation.ts";
import { SETTLEMENT_GRACE_MINUTES } from "../subscriptions/config/policy.ts";
import { paymentErrorSummary } from "./domain/error-summary.ts";
import { ProviderFailureError } from "./domain/incident.ts";
import { newMerchantTransactionId } from "./domain/merchant-transaction-id.ts";
import type { PaymentProvider, ProviderCharge } from "./domain/provider.ts";
import { verifyProviderCharge, type DiscrepancyReason } from "./domain/verify-charge.ts";
import type { WebhookNotice } from "./easypay/webhook.ts";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
type Audit = (entry: AuditEntry) => Promise<void>;

/** Pagamento acabado de confirmar (uma só vez por tentativa), para avisar a empresa. */
export type ConfirmedPayment = {
  tenantId: string;
  attemptId: string;
  contractId: string;
  amount: string;
  paidAt: Date;
  startsAt: Date;
  endsAt: Date;
  reference: { entity: string | null; number: string } | null;
};
export type SettlementDeps = {
  audit: Audit;
  now?: () => Date;
  /** Chamado depois da confirmação, fora da transacção. Um erro aqui não desfaz nem repete a confirmação. */
  onPaid?: (paid: ConfirmedPayment) => Promise<unknown>;
};

export type PaymentChannel = "reference" | "widget";
export type AttemptStatus = "pending" | "paid" | "failed" | "expired" | "discrepancy";
export type AttemptDiscrepancy = DiscrepancyReason | "order_not_payable";

/** Fornecedor com a procura pelo nosso identificador (cobranças criadas pelo widget). */
export type SettlementProvider = PaymentProvider & {
  findChargeByMerchantTransactionId(merchantTransactionId: string): Promise<ProviderCharge | null>;
};

export const PAYMENT_MESSAGES = {
  orderNotPending: "Este pedido já não está por pagar.",
  otherChannel: "Este pedido já tem uma referência de pagamento. Use essa referência.",
  referenceFailed: "Não foi possível gerar a referência agora. Tente daqui a pouco.",
  /** Falha do fornecedor, já comunicada à equipa (aprovado pelo responsável a 30/12/2026). */
  providerDown: "Os pagamentos estão com uma falha e já estamos a tratar dela. Não foi cobrado nada.",
} as const;

/** Tentativa por pagar, como a vê a página da subscrição. */
export type AttemptView = {
  id: string;
  channel: PaymentChannel;
  merchantTransactionId: string;
  amount: string;
  status: AttemptStatus;
  reference: { number: string; entity: string | null; dueAt: string | null } | null;
  createdAt: string;
};

type AttemptRow = Awaited<ReturnType<PrismaClient["paymentAttempt"]["findFirstOrThrow"]>>;

function toView(row: AttemptRow): AttemptView {
  return {
    id: row.id,
    channel: row.channel as PaymentChannel,
    merchantTransactionId: row.merchantTransactionId,
    amount: row.amount.toFixed(2),
    status: row.status as AttemptStatus,
    reference: row.referenceNumber ? { number: row.referenceNumber, entity: row.referenceEntity, dueAt: row.referenceDueAt } : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Tentativa por pagar do pedido por pagar desta empresa, se houver. */
export async function pendingAttempt(db: PrismaClient, tenantId: string, orderId: string): Promise<AttemptView | null> {
  const row = await db.paymentAttempt.findFirst({ where: { tenantId, orderId, status: "pending" } });
  return row ? toView(row) : null;
}

/**
 * Abre (ou devolve a que já existe) a tentativa de pagamento do pedido. Uma por pedido de cada vez; o canal
 * escolhido primeiro fica (uma referência gerada não convive com um pagamento no widget, para não pagar duas vezes).
 */
export async function openAttempt(
  db: PrismaClient,
  input: { tenantId: string; orderId: string; userId: string; channel: PaymentChannel },
  now = new Date(),
): Promise<{ ok: true; attempt: AttemptView; created: boolean } | { ok: false; error: string }> {
  for (let tries = 0; tries < 3; tries += 1) {
    try {
      return await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "subscription_orders" WHERE "id" = ${input.orderId}::uuid AND "tenant_id" = ${input.tenantId} FOR UPDATE`;
        const order = await tx.subscriptionOrder.findFirst({ where: { id: input.orderId, tenantId: input.tenantId } });
        if (!order || effectiveOrderStatus({ status: order.status as OrderStatus, expiresAt: order.expiresAt }, now) !== "pending") {
          return { ok: false as const, error: PAYMENT_MESSAGES.orderNotPending };
        }
        const existing = await tx.paymentAttempt.findFirst({ where: { orderId: order.id, status: "pending" } });
        if (existing) {
          if (existing.channel !== input.channel) return { ok: false as const, error: PAYMENT_MESSAGES.otherChannel };
          return { ok: true as const, attempt: toView(existing), created: false };
        }
        const row = await tx.paymentAttempt.create({
          data: {
            tenantId: input.tenantId,
            orderId: order.id,
            channel: input.channel,
            merchantTransactionId: newMerchantTransactionId(),
            amount: order.amountDue,
            createdBy: input.userId,
          },
        });
        return { ok: true as const, attempt: toView(row), created: true };
      });
    } catch (error) {
      // Identificador repetido (raríssimo) ou duas aberturas ao mesmo tempo: tenta de novo e devolve a que ficou.
      if ((error as { code?: string })?.code !== "P2002") throw error;
    }
  }
  throw new Error("Não foi possível abrir a tentativa de pagamento.");
}

/**
 * Gera a referência na EasyPay para uma tentativa do canal «reference». Se já existe, devolve-a; se a AppyPay já
 * tem uma cobrança com o nosso identificador (pedido anterior interrompido), usa essa em vez de criar outra.
 */
export async function ensureReference(
  db: PrismaClient,
  provider: SettlementProvider,
  input: { tenantId: string; attemptId: string; description: string },
): Promise<AttemptView> {
  const row = await db.paymentAttempt.findFirstOrThrow({ where: { id: input.attemptId, tenantId: input.tenantId } });
  if (row.status !== "pending" || row.channel !== "reference" || row.referenceNumber) return toView(row);
  const charge =
    (await provider.findChargeByMerchantTransactionId(row.merchantTransactionId)) ??
    (await provider.createReferenceCharge({ merchantTransactionId: row.merchantTransactionId, amount: row.amount.toFixed(2), description: input.description }));
  if (charge.merchantTransactionId !== row.merchantTransactionId || !charge.reference) throw new ProviderFailureError("reference_missing", 200, PAYMENT_MESSAGES.referenceFailed);
  // Condicional: duas gravações ao mesmo tempo deixam passar só a primeira (a base recusa mudar depois).
  await db.paymentAttempt.updateMany({
    where: { id: row.id, referenceNumber: null, providerChargeId: null },
    data: {
      providerChargeId: charge.providerChargeId,
      referenceNumber: charge.reference.number,
      referenceEntity: charge.reference.entity,
      referenceDueAt: charge.reference.dueDate,
    },
  });
  return toView(await db.paymentAttempt.findFirstOrThrow({ where: { id: row.id } }));
}

/** Guarda o webhook antes de qualquer decisão. Devolve a tentativa com este identificador, se existir. */
/** O mesmo aviso repetido dentro desta janela não se guarda outra vez nem provoca outra consulta à API. */
export const WEBHOOK_REPEAT_WINDOW_MS = 10 * 60_000;
/** Avisos com identificadores que não são nossos: no máximo estes por hora ficam guardados (a tabela é só de acrescentar). */
export const WEBHOOK_UNKNOWN_PER_HOUR = 200;

/**
 * Guarda o aviso. O webhook é público e não assinado (E-01): um repetido (mesma cobrança, mesmo estado, na
 * janela) e os desconhecidos acima do tecto por hora não se guardam e devolvem `attemptId: null`, para não
 * encherem a tabela nem gerarem consultas à EasyPay. A reconsulta agendada continua a decidir as tentativas.
 */
export async function recordWebhook(
  db: PrismaClient,
  notice: WebhookNotice,
  now: () => Date = () => new Date(),
): Promise<{ attemptId: string | null; tenantId: string | null }> {
  const at = now();
  const attempt = await db.paymentAttempt.findUnique({ where: { merchantTransactionId: notice.merchantTransactionId }, select: { id: true, tenantId: true } });
  const repeated = await db.paymentEvent.findFirst({
    where: {
      merchantTransactionId: notice.merchantTransactionId,
      providerChargeId: notice.providerChargeId,
      status: notice.status,
      receivedAt: { gt: new Date(at.getTime() - WEBHOOK_REPEAT_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (repeated) return { attemptId: null, tenantId: attempt?.tenantId ?? null };
  if (!attempt) {
    const recent = await db.paymentEvent.count({ where: { tenantId: null, receivedAt: { gt: new Date(at.getTime() - 3_600_000) } } });
    if (recent >= WEBHOOK_UNKNOWN_PER_HOUR) return { attemptId: null, tenantId: null };
  }
  await db.paymentEvent.create({
    data: {
      receivedAt: at,
      merchantTransactionId: notice.merchantTransactionId,
      providerChargeId: notice.providerChargeId,
      status: notice.status,
      amount: notice.amount,
      summary: notice.summary,
      tenantId: attempt?.tenantId ?? null,
    },
  });
  return { attemptId: attempt?.id ?? null, tenantId: attempt?.tenantId ?? null };
}

export type SettlementOutcome = "paid" | "already_paid" | "pending" | "failed" | "expired" | "discrepancy" | "closed";

/**
 * Reconsulta a cobrança na API e decide. `chargeIdHint` vem do webhook: só serve para saber que cobrança
 * consultar; o que conta é o que a API devolve (mesmo identificador, mesmo valor, `Success`). O webhook não é
 * assinado (E-01), por isso uma pista errada nunca prejudica a tentativa: se a cobrança indicada não existe ou é
 * de outro identificador, procura-se pelo nosso. Cobrança que não aparece quer só dizer que ainda não foi paga.
 */
export async function settleAttempt(
  db: PrismaClient,
  provider: SettlementProvider,
  input: { attemptId: string; chargeIdHint?: string | null },
  deps: SettlementDeps,
): Promise<SettlementOutcome> {
  const now = deps.now ?? (() => new Date());
  const before = await db.paymentAttempt.findUniqueOrThrow({ where: { id: input.attemptId } });
  if (before.status === "paid") return "already_paid";
  if (before.status === "discrepancy") return "closed";

  let charge: ProviderCharge | null = null;
  if (before.providerChargeId) {
    charge = await provider.getCharge(before.providerChargeId);
  } else {
    if (input.chargeIdHint) {
      const hinted = await provider.getCharge(input.chargeIdHint);
      if (hinted?.merchantTransactionId === before.merchantTransactionId) charge = hinted;
    }
    charge ??= await provider.findChargeByMerchantTransactionId(before.merchantTransactionId);
  }
  const verdict = verifyProviderCharge({ merchantTransactionId: before.merchantTransactionId, amount: before.amount.toFixed(2), currency: "AOA" }, charge);

  type Decision = { outcome: SettlementOutcome; audits: AuditEntry[]; paid?: ConfirmedPayment };
  const decision: Decision = await db.$transaction(async (tx: Tx): Promise<Decision> => {
    await tx.$queryRaw`SELECT 1 FROM "payment_attempts" WHERE "id" = ${before.id}::uuid FOR UPDATE`;
    const row = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: before.id } });
    if (row.status === "paid") return { outcome: "already_paid", audits: [] };
    if (row.status === "discrepancy") return { outcome: "closed", audits: [] };
    const at = now();
    const base = { tenantId: row.tenantId, targetType: "payment_attempt", targetId: row.id } as const;

    // Dados que a API devolveu sobre esta mesma cobrança: entram uma vez.
    const sameCharge = charge && charge.merchantTransactionId === row.merchantTransactionId ? charge : null;
    const learned = {
      ...(sameCharge && !row.providerChargeId ? { providerChargeId: sameCharge.providerChargeId } : {}),
      ...(sameCharge?.reference && !row.referenceNumber
        ? { referenceNumber: sameCharge.reference.number, referenceEntity: sameCharge.reference.entity, referenceDueAt: sameCharge.reference.dueDate }
        : {}),
      ...(sameCharge?.feeAmount && row.feeAmount === null ? { feeAmount: sameCharge.feeAmount } : {}),
      checkedAt: at,
    };

    const discrepancy = async (reason: AttemptDiscrepancy): Promise<Decision> => {
      await tx.paymentAttempt.update({ where: { id: row.id }, data: { ...learned, status: "discrepancy", discrepancyReason: reason, closedAt: row.closedAt ?? at } });
      return { outcome: "discrepancy", audits: [{ ...base, action: "payment.discrepancy", metadata: { reason, amount: row.amount.toFixed(2) } }] };
    };

    if (verdict.outcome === "discrepancy") {
      if (verdict.reason === "charge_not_found") {
        await tx.paymentAttempt.update({ where: { id: row.id }, data: learned });
        return { outcome: row.status === "pending" ? "pending" : (row.status as SettlementOutcome), audits: [] };
      }
      return discrepancy(verdict.reason);
    }
    if (verdict.outcome === "pending") {
      await tx.paymentAttempt.update({ where: { id: row.id }, data: learned });
      return { outcome: row.status === "pending" ? "pending" : (row.status as SettlementOutcome), audits: [] };
    }
    if (verdict.outcome === "failed" || verdict.outcome === "expired") {
      if (row.status !== "pending") {
        await tx.paymentAttempt.update({ where: { id: row.id }, data: learned });
        return { outcome: row.status as SettlementOutcome, audits: [] };
      }
      // Referência expirada na EasyPay: fecha-se a tentativa. Se o pedido ainda estiver aberto, a página volta a
      // oferecer uma referência nova (outra tentativa, outro identificador).
      const status = verdict.outcome;
      await tx.paymentAttempt.update({ where: { id: row.id }, data: { ...learned, status, closedAt: at } });
      return { outcome: status, audits: [{ ...base, action: status === "expired" ? "payment.expired" : "payment.failed" }] };
    }

    // A API diz que está pago, com o nosso identificador e o nosso valor.
    if (row.status !== "pending") return discrepancy("order_not_payable"); // pago depois de expirar ou falhar
    const activation = await activatePaidOrder(tx, {
      tenantId: row.tenantId,
      orderId: row.orderId,
      paymentId: row.id,
      paidAmount: row.amount.toFixed(2),
      paidAt: at,
      byReference: row.channel === "reference" && Boolean(row.referenceNumber ?? sameCharge?.reference),
    });
    if (!activation.ok) return discrepancy(activation.reason === "amount_mismatch" ? "amount_mismatch" : "order_not_payable");
    await tx.paymentAttempt.update({ where: { id: row.id }, data: { ...learned, status: "paid", closedAt: at } });
    const number = row.referenceNumber ?? sameCharge?.reference?.number ?? null;
    return {
      outcome: "paid",
      paid: {
        tenantId: row.tenantId,
        attemptId: row.id,
        contractId: activation.contractId,
        amount: row.amount.toFixed(2),
        paidAt: at,
        startsAt: activation.startsAt,
        endsAt: activation.endsAt,
        reference: number ? { entity: row.referenceEntity ?? sameCharge?.reference?.entity ?? null, number } : null,
      },
      audits: [
        { ...base, action: "payment.confirmed", metadata: { amount: row.amount.toFixed(2), channel: row.channel } },
        {
          action: "subscription.activated",
          tenantId: row.tenantId,
          targetType: "subscription_contract",
          targetId: activation.contractId,
          metadata: { orderId: row.orderId, startsAt: activation.startsAt.toISOString(), endsAt: activation.endsAt.toISOString() },
        },
      ],
    };
  });
  for (const entry of decision.audits) await deps.audit(entry);
  if (decision.paid && deps.onPaid) {
    try {
      await deps.onPaid(decision.paid);
    } catch (error) {
      // O pagamento já está confirmado e o plano activo: o aviso falhar não muda isso. Sem a mensagem (dados).
      console.error(`[pagamentos] aviso de pagamento recebido falhou: ${paymentErrorSummary(error)}`);
    }
  }
  return decision.outcome;
}

/**
 * Reconsulta de rotina (sem depender só do webhook, doc. 05 §9 regra 4): tentativas por pagar que não são
 * vistas há `staleMs`. Quando o pedido já não está por pagar, faz uma última consulta e fecha a tentativa
 * como expirada (ou discrepância, se afinal foi paga).
 */
export async function reconsultAttempts(
  db: PrismaClient,
  provider: SettlementProvider,
  deps: SettlementDeps & { staleMs?: number; batch?: number },
): Promise<{ checked: number; paid: number; expired: number; discrepancies: number; errors: number }> {
  const now = deps.now ?? (() => new Date());
  const since = new Date(now().getTime() - (deps.staleMs ?? 10 * 60_000));
  const due = await db.paymentAttempt.findMany({
    // As que não são vistas há algum tempo e, em todas as voltas, as de pedidos cujo prazo já passou (margem).
    where: { status: "pending", OR: [{ checkedAt: null }, { checkedAt: { lte: since } }, { order: { expiresAt: { lte: now() } } }] },
    orderBy: [{ checkedAt: { sort: "asc", nulls: "first" } }],
    take: deps.batch ?? 50,
    include: { order: { select: { status: true, expiresAt: true } } },
  });
  const result = { checked: 0, paid: 0, expired: 0, discrepancies: 0, errors: 0 };
  for (const attempt of due) {
    try {
      const outcome = await settleAttempt(db, provider, { attemptId: attempt.id }, deps);
      result.checked += 1;
      if (outcome === "paid") result.paid += 1;
      if (outcome === "discrepancy") result.discrepancies += 1;
      // Fecha-se só depois da margem de confirmação: até lá, um pagamento do último minuto ainda pode chegar.
      const graceEnds = new Date(attempt.order.expiresAt.getTime() + SETTLEMENT_GRACE_MINUTES * 60_000);
      const orderOpen = effectiveOrderStatus({ status: attempt.order.status as OrderStatus, expiresAt: graceEnds }, now()) === "pending";
      if (outcome === "pending" && !orderOpen) {
        const { count } = await db.paymentAttempt.updateMany({ where: { id: attempt.id, status: "pending" }, data: { status: "expired", closedAt: now() } });
        if (count === 1) {
          result.expired += 1;
          await deps.audit({ action: "payment.expired", tenantId: attempt.tenantId, targetType: "payment_attempt", targetId: attempt.id });
        }
      }
    } catch {
      // A EasyPay não respondeu: fica para a próxima volta. Sem detalhes (podem citar a resposta).
      result.errors += 1;
    }
  }
  return result;
}
