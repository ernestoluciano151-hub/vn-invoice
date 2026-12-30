/**
 * Cliente da API AppyPay v2.0 (EasyPay), só no servidor. Fonte: appypay.stoplight.io, lida a 04/11/2026:
 * «Get a token» (client credentials, Microsoft Entra, token de 1 h), «Post a Charge», «Get a charge» e
 * «Get all charges». Implementa `PaymentProvider`: o resto da aplicação não conhece a AppyPay.
 *
 * - O token fica em cache até 60 s antes de expirar e nunca sai deste ficheiro (nem para logs).
 * - Erros não citam corpos de resposta nem segredos: só o passo e o código HTTP.
 * - Nenhuma cobrança é inventada: sem resposta válida da API, o resultado é um erro ou `null`.
 */
import Decimal from "decimal.js";
import type { CreateReferenceChargeInput, PaymentProvider, ProviderCharge, ProviderReference } from "../domain/provider.ts";
import { isValidMerchantTransactionId } from "../domain/merchant-transaction-id.ts";
import { toProviderChargeState } from "./charge-status.ts";
import { isEasyPayApiReady, type EasyPayConfig } from "./config.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class EasyPayApiError extends Error {
  override name = "EasyPayApiError";
  readonly step: "token" | "create_charge" | "get_charge" | "find_charge";
  readonly status: number | null;
  constructor(step: EasyPayApiError["step"], status: number | null) {
    super(`EasyPay: ${step} falhou${status === null ? "" : ` (HTTP ${status})`}.`);
    this.step = step;
    this.status = status;
  }
}

const TOKEN_MARGIN_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** «Short description or notes. No special characters are allowed.» [DOC]. Até 50 caracteres (AppyPay, email de 03/12/2026). */
export const DESCRIPTION_MAX = 50;

export type EasyPayProvider = PaymentProvider & {
  /** Procura a cobrança pelo nosso identificador (para as que o widget criou e cujo webhook não chegou). */
  findChargeByMerchantTransactionId(merchantTransactionId: string): Promise<ProviderCharge | null>;
  /** Teste de acesso, só de leitura: procura um identificador que nunca existe. Falha com `EasyPayApiError`. */
  checkAccess(): Promise<void>;
};

/** 14 caracteres: os nossos identificadores têm sempre 15, por isso nunca coincide com uma cobrança. */
export const ACCESS_CHECK_ID = "VNVERIFICACAO0";

export function createEasyPayProvider(config: EasyPayConfig, deps: { fetch?: FetchLike; now?: () => number } = {}): EasyPayProvider {
  if (!isEasyPayApiReady(config)) throw new Error("EasyPay: a API não está configurada.");
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init));
  const now = deps.now ?? (() => Date.now());
  const base = config.apiBaseUrl!;
  let cached: { token: string; expiresAt: number } | null = null;
  let pending: Promise<string> | null = null;

  async function token(): Promise<string> {
    if (cached && now() < cached.expiresAt - TOKEN_MARGIN_MS) return cached.token;
    // Pedidos ao mesmo tempo partilham o mesmo pedido de token.
    pending ??= requestToken().finally(() => {
      pending = null;
    });
    return pending;
  }

  async function requestToken(): Promise<string> {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.secrets.clientId!,
      client_secret: config.secrets.clientSecret!,
      resource: config.tokenResource!,
    });
    const response = await send("token", config.tokenUrl!, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
    });
    const json = (await readJson(response, "token")) as { access_token?: unknown; expires_in?: unknown } | null;
    const accessToken = typeof json?.access_token === "string" ? json.access_token : null;
    const seconds = Number(json?.expires_in);
    if (!accessToken || !Number.isFinite(seconds) || seconds <= 0) throw new EasyPayApiError("token", response.status);
    cached = { token: accessToken, expiresAt: now() + seconds * 1000 };
    return accessToken;
  }

  async function api(step: EasyPayApiError["step"], path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${await token()}`);
    headers.set("Accept", "application/json");
    headers.set("Accept-Language", "pt-BR");
    const response = await send(step, `${base}${path}`, { ...init, headers });
    if (response.status === 401) cached = null; // credenciais revogadas ou token rejeitado: pede outro na próxima vez
    return response;
  }

  async function send(step: EasyPayApiError["step"], url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    } catch {
      throw new EasyPayApiError(step, null);
    }
  }

  const provider: EasyPayProvider = {
    name: "easypay",

    async createReferenceCharge(input: CreateReferenceChargeInput): Promise<ProviderCharge> {
      if (!isValidMerchantTransactionId(input.merchantTransactionId)) throw new Error("merchantTransactionId inválido.");
      const amount = new Decimal(input.amount);
      if (!amount.isFinite() || amount.lte(0)) throw new Error("Valor da cobrança inválido.");
      const response = await api("create_charge", "/charges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amount.toNumber(),
          currency: "AOA",
          description: chargeDescription(input.description),
          merchantTransactionId: input.merchantTransactionId,
          paymentMethod: config.refPaymentMethod,
        }),
      });
      if (response.status !== 200 && response.status !== 202) throw new EasyPayApiError("create_charge", response.status);
      const json = (await readJson(response, "create_charge")) as CreateChargeResponse | null;
      if (!json || typeof json.id !== "string" || !json.id) throw new EasyPayApiError("create_charge", response.status);
      const status = json.responseStatus?.status;
      return {
        providerChargeId: json.id,
        merchantTransactionId: input.merchantTransactionId,
        amount: amount.toFixed(2),
        currency: "AOA",
        // A referência acabada de criar está por pagar; um estado diferente de Success/Failed fica pendente.
        state: status === "Failed" || json.responseStatus?.successful === false ? "failed" : "pending",
        reference: toReference(json.responseStatus?.reference ?? json.reference),
        feeAmount: null,
      };
    },

    async getCharge(providerChargeId: string): Promise<ProviderCharge | null> {
      if (!/^[A-Za-z0-9-]{1,64}$/.test(providerChargeId)) return null;
      const response = await api("get_charge", `/charges/${encodeURIComponent(providerChargeId)}`);
      if (response.status === 404) return null;
      if (response.status !== 200) throw new EasyPayApiError("get_charge", response.status);
      const json = (await readJson(response, "get_charge")) as { payment?: unknown } | null;
      return toCharge(json?.payment);
    },

    async findChargeByMerchantTransactionId(merchantTransactionId: string): Promise<ProviderCharge | null> {
      if (!isValidMerchantTransactionId(merchantTransactionId)) return null;
      const query = new URLSearchParams({ merchantTransactionId, limit: "10" });
      const response = await api("find_charge", `/charges?${query}`);
      if (response.status === 404) return null;
      if (response.status !== 200) throw new EasyPayApiError("find_charge", response.status);
      const json = (await readJson(response, "find_charge")) as { payments?: unknown } | null;
      const list = Array.isArray(json?.payments) ? json.payments : [];
      // Só a que traz exactamente o nosso identificador; uma paga ganha a uma pendente.
      const charges = list.map(toCharge).filter((c): c is ProviderCharge => c?.merchantTransactionId === merchantTransactionId);
      return charges.find((c) => c.state === "paid") ?? charges[0] ?? null;
    },

    async checkAccess(): Promise<void> {
      await provider.findChargeByMerchantTransactionId(ACCESS_CHECK_ID);
    },
  };
  return provider;
}

type CreateChargeResponse = {
  id?: unknown;
  reference?: unknown;
  responseStatus?: { successful?: unknown; status?: unknown; reference?: unknown };
};

async function readJson(response: Response, step: EasyPayApiError["step"]): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new EasyPayApiError(step, response.status);
  }
}

/** Sem caracteres especiais [DOC]: só letras (com acentos), números e espaços, cortado ao tamanho. */
export function chargeDescription(value: string): string {
  const clean = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, DESCRIPTION_MAX)
    .trim();
  return clean || "VN INVOICE";
}

/** Converte a cobrança da AppyPay; campos em falta ou estranhos dão `null` (nunca uma cobrança paga). */
export function toCharge(raw: unknown): ProviderCharge | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || typeof p.merchantTransactionId !== "string") return null;
  const amount = decimalString(p.amount);
  if (amount === null) return null;
  return {
    providerChargeId: p.id,
    merchantTransactionId: p.merchantTransactionId,
    amount,
    currency: typeof p.currency === "string" ? p.currency : "",
    state: toProviderChargeState(p.status),
    reference: toReference(p.reference),
    feeAmount: decimalString(p.applicationFeeAmount),
  };
}

function toReference(raw: unknown): ProviderReference | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.referenceNumber !== "string" || !r.referenceNumber) return null;
  return {
    number: r.referenceNumber,
    entity: typeof r.entity === "string" ? r.entity : null,
    dueDate: typeof r.dueDate === "string" ? r.dueDate : null,
  };
}

/** Número da API (ponto como separador [DOC]) para string canónica; nunca passa por aritmética de `number`. */
export function decimalString(value: unknown): string | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  try {
    const d = new Decimal(value);
    return d.isFinite() ? d.toFixed(2) : null;
  } catch {
    return null;
  }
}
