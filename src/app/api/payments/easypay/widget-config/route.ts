import { prisma } from "@/lib/server/prisma";
import { easyPayConfig, paymentChannels } from "@/lib/server/payments";
import { tenantAction } from "@/lib/server/tenant-action";
import { recordAudit } from "@/modules/audit/recorder";
import { buildWidgetConfig } from "@/modules/payments/easypay/widget";
import { checkWidgetConfigRequest, PROTECTED_RESPONSE_HEADERS } from "@/modules/payments/http/widget-config-guard";
import { openAttempt } from "@/modules/payments/store";

/**
 * Configuração do widget EasyPay para pagar o pedido por pagar da empresa da sessão (doc. 05 §9). O valor e o
 * identificador vêm da tentativa aberta no servidor; o corpo do pedido só diz qual é o pedido. Só quem pode
 * pagar a subscrição (o proprietário), mesmo com a conta pausada.
 */
export async function POST(request: Request) {
  const guard = await tenantAction("subscription", "pay");
  const session = guard.ok ? { userId: guard.value.userId, tenantId: guard.value.tenantId } : null;
  const check = checkWidgetConfigRequest(request, session);
  if (!check.ok) return reply({ error: check.error }, check.status);
  if (!guard.ok) return reply({ error: "forbidden" }, 403);

  const config = easyPayConfig();
  if (!config || !paymentChannels().widget) return reply({ error: "payments_unavailable" }, 503);

  let orderId: unknown;
  try {
    orderId = ((await request.json()) as { orderId?: unknown })?.orderId;
  } catch {
    return reply({ error: "invalid_json" }, 400);
  }
  if (typeof orderId !== "string" || !/^[0-9a-f-]{36}$/i.test(orderId)) return reply({ error: "invalid_order" }, 400);

  const { tenantId, userId } = guard.value;
  const opened = await openAttempt(prisma, { tenantId, orderId, userId, channel: "widget" });
  if (!opened.ok) return reply({ error: "not_payable", message: opened.error }, 409);
  if (opened.created) {
    await recordAudit({ action: "payment.attempt_created", tenantId, actorId: userId, targetType: "payment_attempt", targetId: opened.attempt.id, metadata: { channel: "widget", amount: opened.attempt.amount } });
  }
  const widget = buildWidgetConfig(config, {
    merchantTransactionId: opened.attempt.merchantTransactionId,
    amount: opened.attempt.amount,
    description: "Subscricao VN INVOICE",
  });
  return reply({ scriptUrl: widget.scriptUrl, attributes: widget.attributes }, 200);
}

function reply(body: unknown, status: number) {
  return Response.json(body, { status, headers: PROTECTED_RESPONSE_HEADERS });
}
