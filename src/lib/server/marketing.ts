import { MarketingConfigError, loadMarketingConfig, type MarketingConfig } from "@/modules/communications/marketing/config";
import { createBrevoMarketingContacts } from "@/modules/communications/marketing/brevo-client";
import { createDisabledMarketingContacts } from "@/modules/communications/marketing/contacts";
import { consentSyncKind, syncKeys, type RecordedConsent } from "@/modules/communications/marketing/domain/sync";
import type { ConsentSource } from "@/modules/communications/domain/consent";
import { createMarketingSync, type MarketingSync, type SyncRequest } from "@/modules/communications/marketing/sync-store";
import { prisma } from "./prisma";

/**
 * Brevo no servidor (doc. 05 §4, docs/brevo.md B1). A configuração lê-se na primeira utilização, depois de os
 * segredos `<NOME>_FILE` terem sido carregados no arranque (e validados lá: ligada e incompleta, o servidor não
 * arranca). Desligada, o cliente é o desligado: as mudanças entram na fila e esperam, e nada sai para a rede.
 *
 * As funções `enqueue*` chamam-se depois da transacção de negócio e nunca a fazem falhar: um erro fica no log,
 * sem dados pessoais.
 */
type State = { config: MarketingConfig | null; sync: MarketingSync };
let state: State | null = null;

function load(): State {
  if (state) return state;
  let config: MarketingConfig | null;
  try {
    config = loadMarketingConfig(process.env);
  } catch (error) {
    if (!(error instanceof MarketingConfigError)) throw error;
    console.error("[brevo] configuração inválida; Brevo desligada.");
    config = null;
  }
  const contacts = config?.enabled ? createBrevoMarketingContacts({ apiKey: config.apiKey, listId: config.listId }) : createDisabledMarketingContacts();
  state = { config, sync: createMarketingSync(prisma, contacts, { enabled: Boolean(config?.enabled) }) };
  return state;
}

export function marketingSync(): MarketingSync {
  return load().sync;
}

/** Estado real para o backoffice: ligada, desligada ou com a configuração inválida. */
export function marketingState(): "on" | "off" | "invalid" {
  const { config } = load();
  if (!config) return "invalid";
  return config.enabled ? "on" : "off";
}

/** O segredo do webhook, só com a Brevo ligada. */
export function marketingWebhookSecret(): string | null {
  const { config } = load();
  return config?.enabled ? config.webhookSecret : null;
}

async function safely(label: string, task: () => Promise<unknown>) {
  try {
    await task();
  } catch (error) {
    console.error(`[brevo] falhou pôr na fila (${label}): ${error instanceof Error ? error.name : "erro desconhecido"}`);
  }
}

/** Consentimento comercial dado ou retirado (registo, preferências). */
export async function enqueueConsentSync(userId: string, source: ConsentSource, events: RecordedConsent[]) {
  const requests: SyncRequest[] = [];
  for (const event of events) {
    const kind = consentSyncKind(event, source);
    if (kind) requests.push({ kind, userId, key: syncKeys.consent(event.id) });
  }
  if (requests.length) await safely("consentimento", () => marketingSync().enqueue(requests));
}

/** Trial começado: a empresa acabou de nascer. */
export async function enqueueTrialStarted(tenantId: string, userId: string) {
  await safely("trial_started", () => marketingSync().enqueue([{ kind: "trial_started", userId, tenantId, key: syncKeys.trialStarted(tenantId, userId) }]));
}

/** Plano comprado (pagamento confirmado pela EasyPay): um por proprietário da empresa. */
export async function enqueuePlanPurchased(tenantId: string, contractId: string) {
  await safely("plan_purchased", () => marketingSync().enqueueForOwners("plan_purchased", tenantId, (userId) => syncKeys.planPurchased(contractId, userId)));
}

/** Subscrição expirada (pelas datas ou pelo trial terminado por NIF repetido). */
export async function enqueueSubscriptionExpired(tenantId: string, at: Date) {
  await safely("subscription_expired", () =>
    marketingSync().enqueueForOwners("subscription_expired", tenantId, (userId) => syncKeys.subscriptionExpired(tenantId, at, userId)),
  );
}

/**
 * Conta eliminada: o contacto sai da Brevo. Ainda sem chamador: a eliminação de contas espera pelos prazos de
 * conservação (J-04) e por um procedimento aprovado; quando existir, chama isto antes de apagar a pessoa.
 */
export async function enqueueAccountDeleted(userId: string) {
  await safely("account_deleted", () => marketingSync().enqueue([{ kind: "account_deleted", userId, key: syncKeys.accountDeleted(userId) }]));
}
