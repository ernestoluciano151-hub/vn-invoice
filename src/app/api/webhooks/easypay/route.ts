import { after } from "next/server";
import { recordAudit } from "@/modules/audit/recorder";
import { paymentErrorSummary } from "@/modules/payments/domain/error-summary";
import { handleWebhook } from "@/modules/payments/http/webhook-handler";
import { recordWebhook, settleAttempt } from "@/modules/payments/store";
import { paymentProvider } from "@/lib/server/payments";
import { prisma } from "@/lib/server/prisma";

/**
 * Webhook de cobranças da EasyPay (doc. 05 §9). Endereço a dar à EasyPay: `<BETTER_AUTH_URL>/api/webhooks/easypay`.
 * Público (a EasyPay não tem sessão), por isso não confia no corpo: guarda o evento, responde e reconsulta a
 * cobrança na API antes de activar o que quer que seja.
 */
export async function POST(request: Request) {
  const provider = paymentProvider();
  return handleWebhook(request, {
    enabled: provider !== null,
    record: (notice) => recordWebhook(prisma, notice),
    settle: (attemptId, notice) =>
      settleAttempt(prisma, provider!, { attemptId, chargeIdHint: notice.providerChargeId }, { audit: recordAudit }),
    afterResponse: (task) => after(task),
    onError: (stage, error) => console.error(`[pagamentos] webhook (${stage}) falhou: ${paymentErrorSummary(error)}`),
  });
}
