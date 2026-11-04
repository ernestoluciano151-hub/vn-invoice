/**
 * Indicadores de atendimento lidos da API de relatórios do Chatwoot (doc. 03 §3.5, doc. 05 §3), para o
 * backoffice. Só no servidor: o token nunca vai ao browser, aos logs nem às mensagens de erro.
 *
 * Fontes (lidas a 05/11/2026): developers.chatwoot.com, «Get account reports summary» e «Account conversation
 * metrics»; confirmado no código do Chatwoot 4.19.1 (app/controllers/api/v2/accounts/reports_controller.rb,
 * app/helpers/date_range_helper.rb, app/listeners/reporting_event_listener.rb, app/policies/report_policy.rb):
 * - `GET /api/v2/accounts/{account_id}/reports/summary?type=account&since=&until=`: `since` e `until` em segundos
 *   desde 1970; tempos médios em segundos; traz também `previous` (o período anterior com a mesma duração);
 * - `GET /api/v2/accounts/{account_id}/reports/conversations?type=account`: `open`, `unattended`, `unassigned`;
 * - autenticação `Authorization: Bearer <token de acesso do utilizador>` (Chatwoot 4.19.0 ou posterior);
 * - os relatórios só respondem a um utilizador administrador da conta do Chatwoot.
 */
type Env = Record<string, string | undefined>;

export type ChatwootReportsConfig =
  | { ready: false; missing: string[] }
  | { ready: true; baseUrl: string; accountId: string; token: string };

export function loadChatwootReportsConfig(env: Env): ChatwootReportsConfig {
  if (env.CHATWOOT_ENABLED !== "true") return { ready: false, missing: ["CHATWOOT_ENABLED"] };
  const baseUrl = env.CHATWOOT_BASE_URL?.trim().replace(/\/+$/, "");
  const accountId = env.CHATWOOT_ACCOUNT_ID?.trim();
  const token = env.CHATWOOT_REPORTS_TOKEN?.trim();
  const missing = [!baseUrl && "CHATWOOT_BASE_URL", !accountId && "CHATWOOT_ACCOUNT_ID", !token && "CHATWOOT_REPORTS_TOKEN"].filter((x): x is string => Boolean(x));
  if (accountId && !/^\d{1,10}$/.test(accountId)) missing.push("CHATWOOT_ACCOUNT_ID (número)");
  let origin: string | null = null;
  try {
    const url = baseUrl ? new URL(baseUrl) : null;
    if (url && url.protocol !== "https:" && env.NODE_ENV === "production") missing.push("CHATWOOT_BASE_URL (https)");
    origin = url?.origin ?? null;
  } catch {
    missing.push("CHATWOOT_BASE_URL (endereço)");
  }
  if (missing.length || !origin || !accountId || !token) return { ready: false, missing };
  return { ready: true, baseUrl: origin, accountId, token };
}

export type PeriodSummary = {
  conversations: number | null;
  resolutions: number | null;
  /** Segundos. */
  avgFirstResponse: number | null;
  /** Segundos. */
  avgResolution: number | null;
};

export type SupportIndicators = {
  open: number | null;
  unattended: number | null;
  unassigned: number | null;
  days: number;
  current: PeriodSummary;
  previous: PeriodSummary;
  fetchedAt: string;
};

export class ChatwootReportsError extends Error {
  override name = "ChatwootReportsError";
  readonly step: "summary" | "conversations";
  readonly status: number | null;
  constructor(step: "summary" | "conversations", status: number | null) {
    // Sem corpo da resposta, sem endereço e sem token.
    super(`Chatwoot: o pedido «${step}» falhou${status ? ` (${status})` : ""}.`);
    this.step = step;
    this.status = status;
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function period(raw: unknown): PeriodSummary {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    conversations: num(p.conversations_count),
    resolutions: num(p.resolutions_count),
    avgFirstResponse: num(p.avg_first_response_time),
    avgResolution: num(p.avg_resolution_time),
  };
}

export async function fetchSupportIndicators(
  config: Extract<ChatwootReportsConfig, { ready: true }>,
  options: { fetch?: FetchLike; now?: Date; days?: number; timeoutMs?: number } = {},
): Promise<SupportIndicators> {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? new Date();
  const days = options.days ?? 7;
  const until = Math.floor(now.getTime() / 1000);
  const since = until - days * 86_400;
  const base = `${config.baseUrl}/api/v2/accounts/${encodeURIComponent(config.accountId)}/reports`;
  const init: RequestInit = { headers: { Authorization: `Bearer ${config.token}`, Accept: "application/json" }, cache: "no-store", redirect: "error" };

  async function get(step: "summary" | "conversations", url: string): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(url, { ...init, signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
    } catch {
      throw new ChatwootReportsError(step, null);
    }
    if (!response.ok) throw new ChatwootReportsError(step, response.status);
    try {
      return await response.json();
    } catch {
      throw new ChatwootReportsError(step, response.status);
    }
  }

  const [summary, conversations] = await Promise.all([
    get("summary", `${base}/summary?${new URLSearchParams({ type: "account", since: String(since), until: String(until) })}`),
    get("conversations", `${base}/conversations?${new URLSearchParams({ type: "account" })}`),
  ]);
  const s = (summary && typeof summary === "object" ? summary : {}) as Record<string, unknown>;
  const c = (conversations && typeof conversations === "object" ? conversations : {}) as Record<string, unknown>;
  return {
    open: num(c.open),
    unattended: num(c.unattended),
    unassigned: num(c.unassigned),
    days,
    current: period(s),
    previous: period(s.previous),
    fetchedAt: now.toISOString(),
  };
}

/** «2 h 5 min», «45 min», «30 s». */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "Sem dados";
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  return `${Math.round(hours / 24)} dias`;
}
