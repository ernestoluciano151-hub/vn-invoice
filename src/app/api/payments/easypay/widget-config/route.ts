import { auth } from "@/modules/identity/auth";
import { EasyPayConfigError, isEasyPayAvailable, loadEasyPayConfig } from "@/modules/payments/easypay/config";
import {
  checkWidgetConfigRequest,
  PROTECTED_RESPONSE_HEADERS,
  type RequestSession,
} from "@/modules/payments/http/widget-config-guard";

/**
 * Configuração do widget EasyPay para a página de pagamento (docs/consolidacao/05 §9).
 * Estado actual: exige sessão com empresa activa; sem a tentativa de pagamento na base de dados
 * (Fase 5) nunca devolve chaves.
 */
export async function POST(request: Request) {
  const guard = checkWidgetConfigRequest(request, await currentSession(request));
  if (!guard.ok) return reply({ error: guard.error }, guard.status);

  let available = false;
  try {
    available = isEasyPayAvailable(loadEasyPayConfig(process.env));
  } catch (error) {
    // A mensagem pode citar variáveis; não sai para o cliente.
    if (!(error instanceof EasyPayConfigError)) throw error;
  }
  if (!available) return reply({ error: "payments_unavailable" }, 503);

  // Fase 5: ler a tentativa de pagamento pendente da empresa da sessão (valor e merchantTransactionId
  // do servidor) e devolver buildWidgetConfig(config, payment). Até lá não há nada para pagar.
  return reply({ error: "payments_not_ready" }, 503);
}

/** Sessão validada pelo Better Auth; sem empresa activa conta como sem sessão. */
async function currentSession(request: Request): Promise<RequestSession> {
  const session = await auth.api.getSession({ headers: request.headers });
  const tenantId = session?.session.activeOrganizationId;
  return session && tenantId ? { userId: session.user.id, tenantId } : null;
}

function reply(body: unknown, status: number) {
  return Response.json(body, { status, headers: PROTECTED_RESPONSE_HEADERS });
}
