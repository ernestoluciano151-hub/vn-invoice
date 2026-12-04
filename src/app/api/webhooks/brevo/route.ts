import { createBrevoOptOut } from "@/modules/communications/marketing/opt-out";
import { handleBrevoWebhook } from "@/modules/communications/marketing/webhook-handler";
import { marketingState, marketingSync, marketingWebhookSecret } from "@/lib/server/marketing";
import { prisma } from "@/lib/server/prisma";

/**
 * Webhook de marketing da Brevo (docs/brevo.md B1, passo 5). Endereço a dar à Brevo na etapa B2:
 * `<BETTER_AUTH_URL>/api/webhooks/brevo`, com o cabeçalho próprio que leva BREVO_WEBHOOK_SECRET. Só a saída pelo
 * link e a queixa de spam fazem alguma coisa: gravam o «não» comercial na app. Desligada, recusa tudo.
 */
export async function POST(request: Request) {
  return handleBrevoWebhook(request, {
    enabled: marketingState() === "on",
    secret: marketingWebhookSecret(),
    optOut: createBrevoOptOut(prisma, marketingSync()),
    onError: (error) => console.error(`[brevo] webhook falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`),
    onIgnored: (event) => console.info(`[brevo] webhook ignorado: evento «${event}»`),
  });
}
