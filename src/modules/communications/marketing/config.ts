/**
 * Configuração da Brevo (doc. 05 §4, docs/brevo.md B1). Desligada (BREVO_ENABLED diferente de "true"), não há
 * cliente, nenhum pedido sai para a rede, o webhook recusa tudo e o backoffice diz «Desligado».
 *
 * Segredos só no servidor: em produção BREVO_API_KEY_FILE e BREVO_WEBHOOK_SECRET_FILE (Docker secrets, lidos no
 * arranque por secret-files.ts). Ligada, a falta de um valor impede o servidor de arrancar; desligada, nada é
 * exigido. As mensagens citam o nome da variável, nunca o valor.
 */
type Env = Record<string, string | undefined>;

export type MarketingConfig =
  | { enabled: false }
  | { enabled: true; apiKey: string; listId: number; webhookSecret: string };

export class MarketingConfigError extends Error {
  override name = "MarketingConfigError";
}

/**
 * Cabeçalho que a Brevo envia em cada aviso do webhook, com o segredo. A Brevo permite acrescentar cabeçalhos
 * próprios ao webhook («headers», usados para autenticação: https://developers.brevo.com/docs/secured-webhooks);
 * o nome é nosso e configura-se na etapa B2, ao criar o webhook.
 */
export const BREVO_WEBHOOK_HEADER = "x-vninvoice-webhook-secret";

/** Mínimo para o segredo do webhook (ex.: openssl rand -base64 48 dá 64). */
export const WEBHOOK_SECRET_MIN_LENGTH = 32;

export function loadMarketingConfig(env: Env): MarketingConfig {
  if (env.BREVO_ENABLED !== "true") return { enabled: false };
  const apiKey = env.BREVO_API_KEY?.trim() ?? "";
  const listRaw = env.BREVO_LIST_ID?.trim() ?? "";
  const webhookSecret = env.BREVO_WEBHOOK_SECRET?.trim() ?? "";
  const missing = [!apiKey && "BREVO_API_KEY", !listRaw && "BREVO_LIST_ID", !webhookSecret && "BREVO_WEBHOOK_SECRET"].filter(
    (v): v is string => Boolean(v),
  );
  if (missing.length) throw new MarketingConfigError(`Brevo ligada mas falta ${missing.join(", ")}.`);
  if (!/^[1-9][0-9]{0,9}$/.test(listRaw)) throw new MarketingConfigError("Brevo ligada mas BREVO_LIST_ID não é um número de lista válido.");
  if (webhookSecret.length < WEBHOOK_SECRET_MIN_LENGTH) {
    throw new MarketingConfigError(`Brevo ligada mas BREVO_WEBHOOK_SECRET tem menos de ${WEBHOOK_SECRET_MIN_LENGTH} caracteres.`);
  }
  return { enabled: true, apiKey, listId: Number(listRaw), webhookSecret };
}
