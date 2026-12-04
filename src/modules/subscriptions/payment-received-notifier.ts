/**
 * Envio do email «Pagamento recebido» aos proprietários da empresa (decidido pelo responsável a 03/12/2026).
 * Chamado depois de a EasyPay confirmar o pagamento e de a API o verificar (payments/store.ts, `onPaid`).
 * Uma só vez por pagamento: a chave `payment_received:<tentativa>` em `subscription_notices` decide quem envia,
 * mesmo que o webhook e a reconsulta cheguem ao mesmo tempo. Só servidor.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import type { AuditEntry } from "../audit/domain/audit-entry.ts";
import type { EmailKind } from "../communications/email/outbox-policy.ts";
import type { EmailMessage } from "../communications/email/sender.ts";
import { subscriptionNoticeEmail } from "../communications/email/templates.ts";
import { paymentReceivedMessage } from "./domain/payment-received.ts";

/** O que a confirmação do pagamento sabe (a empresa vem da tentativa gravada, nunca do pedido HTTP). */
export type PaidPayment = {
  tenantId: string;
  attemptId: string;
  contractId: string;
  amount: string;
  paidAt: Date;
  startsAt: Date;
  endsAt: Date;
  reference: { entity: string | null; number: string } | null;
};

export type PaymentReceivedDeps = {
  enqueue: (kind: EmailKind, message: EmailMessage) => Promise<unknown>;
  audit: (entry: AuditEntry) => Promise<void>;
  subscriptionUrl: string;
  /** Formata o valor em Kz (ex.: «6.500,00 Kz»). */
  formatAmount: (amount: string) => string;
};

export function createPaymentReceivedNotifier(db: PrismaClient, deps: PaymentReceivedDeps) {
  return async function notifyPaymentReceived(paid: PaidPayment): Promise<"sent" | "skipped"> {
    const claimed = await db.subscriptionNotice.createMany({ data: [{ tenantId: paid.tenantId, kind: `payment_received:${paid.attemptId}` }], skipDuplicates: true });
    if (claimed.count !== 1) return "skipped";
    const contract = await db.subscriptionContract.findFirstOrThrow({
      where: { id: paid.contractId, tenantId: paid.tenantId },
      select: { duration: true, planVersion: { select: { plan: { select: { name: true } } } }, tenant: { select: { name: true } } },
    });
    const message = paymentReceivedMessage({
      planName: contract.planVersion.plan.name,
      duration: contract.duration,
      amount: deps.formatAmount(paid.amount),
      paidAt: paid.paidAt,
      startsAt: paid.startsAt,
      endsAt: paid.endsAt,
      reference: paid.reference,
    });
    const owners = await db.member.findMany({ where: { organizationId: paid.tenantId, role: "owner" }, select: { user: { select: { email: true } } } });
    for (const owner of owners) {
      await deps.enqueue("subscription", {
        to: owner.user.email,
        ...subscriptionNoticeEmail({ companyName: contract.tenant.name, subject: message.subject, paragraphs: message.paragraphs, url: deps.subscriptionUrl }),
      });
    }
    await deps.audit({
      action: "subscription.notice_sent",
      tenantId: paid.tenantId,
      targetType: "payment_attempt",
      targetId: paid.attemptId,
      metadata: { kind: "payment_received", recipients: owners.length },
    });
    return "sent";
  };
}
