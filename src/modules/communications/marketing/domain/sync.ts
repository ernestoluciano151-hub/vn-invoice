/**
 * Sincronização dos contactos comerciais com a Brevo (doc. 05 §4, docs/brevo.md B1). Puro, sem I/O.
 *
 * Regras (docs/brevo.md §2): só entra na Brevo quem tem o consentimento comercial em vigor, conferido outra vez
 * no momento do envio; a app é a origem; vão só o email, o primeiro nome, o nome da empresa, o plano e o estado
 * da subscrição; retirar o consentimento ou eliminar a conta tira o contacto.
 */
import { createHash } from "node:crypto";

export const MARKETING_SYNC_KINDS = [
  "consent_given",
  "consent_withdrawn",
  "trial_started",
  "plan_purchased",
  "subscription_expired",
  "account_deleted",
] as const;
export type MarketingSyncKind = (typeof MARKETING_SYNC_KINDS)[number];
export const isMarketingSyncKind = (value: unknown): value is MarketingSyncKind =>
  typeof value === "string" && (MARKETING_SYNC_KINDS as readonly string[]).includes(value);

/** Eventos da subscrição que também ficam registados como evento na Brevo (para as automações da etapa B3). */
export const MARKETING_EVENT_NAMES = ["trial_started", "plan_purchased", "subscription_expired"] as const;
export type MarketingEventName = (typeof MARKETING_EVENT_NAMES)[number];
const isEventName = (kind: MarketingSyncKind): kind is MarketingEventName => (MARKETING_EVENT_NAMES as readonly string[]).includes(kind);

/**
 * Tudo o que pode sair sobre uma pessoa. De propósito, nenhum campo fiscal: nem NIF, nem valores, nem documentos.
 * O plano é o código do nível (ex.: "PRO") ou "TRIAL"; o estado é o da subscrição (ex.: "trialing").
 */
export type MarketingContact = {
  email: string;
  firstName: string;
  companyName: string;
  plan: string;
  subscriptionStatus: string;
};
export const MARKETING_CONTACT_FIELDS = ["email", "firstName", "companyName", "plan", "subscriptionStatus"] as const satisfies readonly (keyof MarketingContact)[];

/** Plano mostrado durante o trial, sem contrato. */
export const TRIAL_PLAN_LABEL = "TRIAL";

/** Primeiro nome: a primeira palavra do nome da conta (nunca o nome completo). */
export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0]?.slice(0, 60) ?? "";
}

/** Copia só os campos permitidos, cortados, para nada a mais escapar por um objecto maior. */
export function minimalContact(input: MarketingContact): MarketingContact {
  return {
    email: input.email.trim().toLowerCase(),
    firstName: input.firstName.trim().slice(0, 60),
    companyName: input.companyName.trim().slice(0, 120),
    plan: input.plan.trim().slice(0, 40),
    subscriptionStatus: input.subscriptionStatus.trim().slice(0, 40),
  };
}

/** Resumo estável do contacto, para não repetir um envio igual ao anterior. */
export function contactHash(contact: MarketingContact): string {
  const c = minimalContact(contact);
  return createHash("sha256")
    .update(MARKETING_CONTACT_FIELDS.map((f) => c[f]).join("\u0000"))
    .digest("hex");
}

/** O que a Brevo tem hoje desta pessoa, segundo a última linha enviada da fila. */
export type SyncedState = { inBrevo: false } | { inBrevo: true; email: string; payloadHash: string | null };

export type SyncInput = {
  kind: MarketingSyncKind;
  /** Consentimento comercial em vigor agora (effectiveConsents), não o que havia quando a linha entrou. */
  commercialConsent: boolean;
  /** Contacto montado agora; nulo se a conta já não existe. */
  contact: MarketingContact | null;
  synced: SyncedState;
};

export type SyncStep =
  | { op: "remove"; email: string }
  | { op: "upsert"; contact: MarketingContact; payloadHash: string }
  | { op: "event"; email: string; name: MarketingEventName };

export type SyncPlan = { action: "upsert" | "remove" | "none"; steps: SyncStep[] };

/**
 * O que fazer com uma linha da fila. Sem consentimento (ou sem conta), o contacto sai se lá estiver e nada mais
 * sai; com consentimento, o contacto entra ou é actualizado (só se mudou) e, nos eventos da subscrição, o evento
 * fica registado. Se o email mudou, o contacto antigo sai primeiro.
 */
export function planSync(input: SyncInput): SyncPlan {
  const remove = (): SyncPlan =>
    input.synced.inBrevo ? { action: "remove", steps: [{ op: "remove", email: input.synced.email }] } : { action: "none", steps: [] };

  if (input.kind === "account_deleted" || !input.contact || !input.commercialConsent) return remove();

  const contact = minimalContact(input.contact);
  if (!contact.email) return remove();
  const payloadHash = contactHash(contact);
  const steps: SyncStep[] = [];
  if (input.synced.inBrevo && input.synced.email !== contact.email) steps.push({ op: "remove", email: input.synced.email });
  const unchanged = input.synced.inBrevo && input.synced.email === contact.email && input.synced.payloadHash === payloadHash;
  if (!unchanged) steps.push({ op: "upsert", contact, payloadHash });
  if (isEventName(input.kind)) steps.push({ op: "event", email: contact.email, name: input.kind });
  return { action: steps.length ? "upsert" : "none", steps };
}

/** Chaves de idempotência: a mesma mudança dá sempre a mesma chave, e a fila guarda uma só linha. */
export const syncKeys = {
  consent: (consentEventId: string) => `consent:${consentEventId}`,
  trialStarted: (tenantId: string, userId: string) => `trial_started:${tenantId}:${userId}`,
  planPurchased: (contractId: string, userId: string) => `plan_purchased:${contractId}:${userId}`,
  subscriptionExpired: (tenantId: string, at: Date, userId: string) => `subscription_expired:${tenantId}:${at.toISOString()}:${userId}`,
  accountDeleted: (userId: string) => `account_deleted:${userId}`,
};

/** Um consentimento gravado (prova em consent_events) e o que entra na fila por causa dele. */
export type RecordedConsent = { id: string; purpose: string; value: boolean };

/**
 * Só o consentimento comercial interessa à Brevo. Um «não» dado no registo não entra na fila: a pessoa nunca
 * esteve na Brevo.
 */
export function consentSyncKind(event: RecordedConsent, source: string): "consent_given" | "consent_withdrawn" | null {
  if (event.purpose !== "commercial") return null;
  if (event.value) return "consent_given";
  return source === "sign_up" ? null : "consent_withdrawn";
}

// ---- Novas tentativas (como a email_outbox, doc. 05 §1) ----

export const SYNC_MAX_ATTEMPTS = 5;
export const SYNC_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
/** Uma linha «a enviar» há mais do que isto ficou presa (o processo caiu a meio). */
export const SYNC_STUCK_AFTER_MS = 5 * 60_000;

export type SyncFailureOutcome = { status: "pending"; nextAttemptAt: Date } | { status: "failed" };

/** Depois de uma tentativa falhada: tentar de novo mais tarde, ou desistir. */
export function afterSyncFailure(attempts: number, now: Date, permanent: boolean): SyncFailureOutcome {
  if (permanent || attempts >= SYNC_MAX_ATTEMPTS) return { status: "failed" };
  const delay = SYNC_RETRY_DELAYS_MS[Math.min(attempts, SYNC_RETRY_DELAYS_MS.length) - 1] ?? SYNC_RETRY_DELAYS_MS[0];
  return { status: "pending", nextAttemptAt: new Date(now.getTime() + delay) };
}
