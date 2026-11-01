import type { AgtConfig, AgtService } from "../config/environments.ts";
import { assertServiceAllowed } from "../config/environments.ts";
import { extractErrors, type AgtErrorItem } from "../errors/agt-errors.ts";

/** [DOC] Basic Auth: `Authorization: Basic base64(username:password)`. */
export function basicAuthHeader(username: string, password: string): string {
  if (username.includes(":")) throw new Error("O username de Basic Auth não pode conter ':'.");
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

export type AgtHttpResult =
  | { kind: "ok"; status: number; body: unknown }
  | { kind: "agt_error"; status: number; body: unknown; errors: AgtErrorItem[] }
  | { kind: "network_error"; message: string }
  | { kind: "timeout" };

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Transporte HTTP para a AGT. Não regista credenciais, cabeçalhos de
 * autorização nem payloads assinados. Não faz retries — isso é decidido pela
 * camada de submissão/polling, que conhece a idempotência de cada operação.
 */
export class AgtHttpClient {
  private readonly config: AgtConfig;
  private readonly fetchImpl: FetchLike;

  constructor(config: AgtConfig, fetchImpl: FetchLike = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  async post(service: AgtService, body: Record<string, unknown>): Promise<AgtHttpResult> {
    assertServiceAllowed(this.config, service);
    if (this.config.environment === "mock") {
      throw new Error("Em modo mock use um FetchLike falso no construtor; não há servidor remoto.");
    }
    if (!this.config.baseUrl || !this.config.credentials) throw new Error("Configuração AGT incompleta.");

    const url = `${this.config.baseUrl}${this.config.paths[service]}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    let status: number;
    let parsed: unknown;
    try {
      const res = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: basicAuthHeader(this.config.credentials.username, this.config.credentials.password),
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      status = res.status;
      // Lido dentro do try: o timeout também cobre a leitura do corpo.
      parsed = await safeJson(res);
    } catch (e) {
      if ((e as Error).name === "AbortError") return { kind: "timeout" };
      return { kind: "network_error", message: (e as Error).message };
    } finally {
      clearTimeout(timer);
    }
    return interpretResponse(status, parsed);
  }
}

async function safeJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { nonJsonBody: text.slice(0, 2000) };
  }
}

export function interpretResponse(status: number, body: unknown): AgtHttpResult {
  if (status >= 200 && status < 300) return { kind: "ok", status, body };
  return { kind: "agt_error", status, body, errors: extractErrors(body, status) };
}
