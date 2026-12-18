import { pushConfig, pushStore } from "@/lib/server/push";
import { checkResubscribeRequest, parseResubscribeBody } from "@/modules/communications/push/domain/resubscribe";
import { getSession } from "@/modules/identity/session";

/**
 * O service worker chama esta rota quando o browser renova a subscrição push (pushsubscriptionchange), para o
 * servidor deixar de enviar para o endereço antigo (doc. 05 §11, revisão de 16/12/2026). Só troca se o
 * endereço antigo for da pessoa da sessão; um dispositivo que ela desligou não volta.
 */
export async function POST(request: Request) {
  const session = await getSession();
  const check = checkResubscribeRequest(request, session !== null);
  if (!check.ok) return reply({ error: check.error }, check.status);
  if (!pushConfig.enabled) return reply({ error: "push_disabled" }, 503);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "invalid_json" }, 400);
  }
  const parsed = parseResubscribeBody(body);
  if (!parsed) return reply({ error: "invalid_subscription" }, 400);
  const replaced = await pushStore.replace(session!.user.id, parsed.oldEndpoint, parsed.subscription, request.headers.get("user-agent"));
  return replaced ? reply({ ok: true }, 200) : reply({ error: "not_yours" }, 403);
}

/** A chave pública VAPID (pública por natureza), para o browser renovar quando não sabe qual era. */
export async function GET() {
  if (!pushConfig.enabled) return reply({ error: "push_disabled" }, 503);
  return reply({ publicKey: pushConfig.publicKey }, 200);
}

function reply(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
}
