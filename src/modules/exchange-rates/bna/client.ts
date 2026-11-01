/**
 * Obtenção das taxas de referência de venda do BNA (só servidor).
 *
 * Sincronização: cada taxa fica em memória durante CACHE_TTL_MS; depois volta a
 * ser pedida ao BNA. Se o BNA falhar, devolve-se a última taxa obtida marcada
 * como `stale`, nunca uma taxa inventada.
 */
import { FOREIGN_CURRENCIES, type ExchangeRate, type ForeignCurrency } from "../types.ts";
import { bnaReferenceRateUrl, parseBnaReferenceRate } from "./parse.ts";

export const CACHE_TTL_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type RateLookup =
  | { ok: true; rate: ExchangeRate; stale: boolean }
  | { ok: false; currency: ForeignCurrency; reason: string };

export class BnaRateClient {
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly cache = new Map<ForeignCurrency, { rate: ExchangeRate; at: number }>();

  constructor(fetchImpl: FetchLike = fetch, now: () => number = Date.now) {
    this.fetchImpl = fetchImpl;
    this.now = now;
  }

  async get(currency: ForeignCurrency): Promise<RateLookup> {
    const cached = this.cache.get(currency);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return { ok: true, rate: cached.rate, stale: false };
    const reason = await this.refresh(currency);
    const fresh = this.cache.get(currency);
    if (fresh && reason === null) return { ok: true, rate: fresh.rate, stale: false };
    if (fresh) return { ok: true, rate: fresh.rate, stale: true };
    return { ok: false, currency, reason: reason ?? "Taxa indisponível." };
  }

  async getAll(): Promise<RateLookup[]> {
    return Promise.all(FOREIGN_CURRENCIES.map((c) => this.get(c.code)));
  }

  /** null = sucesso; texto = motivo da falha. */
  private async refresh(currency: ForeignCurrency): Promise<string | null> {
    try {
      const res = await this.fetchImpl(bnaReferenceRateUrl(currency), {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return `BNA respondeu ${res.status}.`;
      const parsed = parseBnaReferenceRate(await res.json(), currency, new Date(this.now()).toISOString());
      if (!parsed.ok) return parsed.reason;
      this.cache.set(currency, { rate: parsed.rate, at: this.now() });
      return null;
    } catch (e) {
      return e instanceof Error && e.name === "TimeoutError" ? "O BNA não respondeu a tempo." : "Sem ligação ao BNA.";
    }
  }
}
