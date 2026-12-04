/**
 * Cliente da API v3 da Brevo (doc. 05 §4). Só é criado com BREVO_ENABLED=true; desligado, a app usa a
 * implementação desligada e este ficheiro nunca chama a rede.
 *
 * Confirmado na documentação oficial (consultada a 04/12/2026):
 * - base `https://api.brevo.com/v3`, chave no cabeçalho `api-key`;
 * - POST /contacts → 201 (criado) ou 204 (actualizado com `updateEnabled`)
 *   (https://developers.brevo.com/reference/create-contact, https://developers.brevo.com/docs/synchronise-contact-lists);
 * - DELETE /contacts/{identifier}?identifierType=email_id → 204; 404 = não existe
 *   (https://developers.brevo.com/reference/delete-contact);
 * - POST /events → 204 (https://developers.brevo.com/reference/create-event).
 * Os erros guardam só o código HTTP: o corpo da resposta pode trazer o email.
 */
import { brevoContactBody, brevoContactPath, brevoEventBody } from "./domain/brevo-payload.ts";
import { MarketingSyncError, type MarketingContacts } from "./contacts.ts";

export const BREVO_API_BASE = "https://api.brevo.com/v3";
const TIMEOUT_MS = 15_000;

/** Códigos em que repetir não resolve: pedido inválido, chave recusada, operação não permitida. */
const PERMANENT_STATUSES = new Set([400, 401, 403, 405]);

export type BrevoClientConfig = { apiKey: string; listId: number };

export function createBrevoMarketingContacts(config: BrevoClientConfig, fetchImpl: typeof fetch = fetch): MarketingContacts {
  async function call(method: "POST" | "DELETE", path: string, body: unknown, accept: (status: number) => boolean) {
    let response: Response;
    try {
      response = await fetchImpl(`${BREVO_API_BASE}${path}`, {
        method,
        headers: {
          accept: "application/json",
          "api-key": config.apiKey,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
    } catch (error) {
      throw new MarketingSyncError(`A Brevo não respondeu (${error instanceof Error ? error.name : "erro"}).`);
    }
    // O corpo não se lê nem se guarda (pode ter o email); só se liberta a ligação.
    await response.body?.cancel().catch(() => undefined);
    if (accept(response.status)) return;
    throw new MarketingSyncError(`A Brevo respondeu ${response.status}.`, PERMANENT_STATUSES.has(response.status));
  }

  return {
    async upsertContact(contact) {
      await call("POST", "/contacts", brevoContactBody(contact, config.listId), (s) => s === 201 || s === 204);
    },
    async removeContact(email) {
      await call("DELETE", brevoContactPath(email), undefined, (s) => s === 204 || s === 404);
    },
    async recordEvent(email, name) {
      await call("POST", "/events", brevoEventBody(email, name), (s) => s === 204);
    },
  };
}
