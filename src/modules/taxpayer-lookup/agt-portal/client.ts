/**
 * Consulta de NIF no Portal do Contribuinte (só servidor).
 *
 * Só corre quando o utilizador carrega em "Preencher pelo NIF". Para não
 * sobrecarregar o portal: resultados em memória (CACHE_FOUND_MS /
 * CACHE_NOT_FOUND_MS), pedidos iguais em curso partilhados e no máximo
 * RATE_LIMIT_MAX consultas novas por minuto. Se o portal falhar, devolve-se o
 * motivo e o utilizador preenche à mão; nunca se inventam dados.
 */
import { isLookupableTaxId, normalizeTaxId } from "../domain/suggest.ts";
import type { TaxpayerLookup } from "../types.ts";
import { NIF_AJAX_URL, NIF_PAGE_URL, extractViewState, nifSearchBody, parseNifSearchResponse } from "./parse.ts";
import type { PortalTransport } from "./https-transport.ts";

export const CACHE_FOUND_MS = 24 * 60 * 60 * 1000;
export const CACHE_NOT_FOUND_MS = 60 * 60 * 1000;
export const RATE_LIMIT_MAX = 20;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const USER_AGENT = "VN-INVOICE/1.0 (consulta de NIF)";

type Cached = { result: TaxpayerLookup; at: number; ttl: number };

const UNAVAILABLE: TaxpayerLookup = { ok: false, code: "unavailable", reason: "O Portal do Contribuinte não está a responder." };

export class AgtPortalNifClient {
  private readonly transport: PortalTransport;
  private readonly now: () => number;
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<string, Promise<TaxpayerLookup>>();
  private recent: number[] = [];

  constructor(transport: PortalTransport, now: () => number = Date.now) {
    this.transport = transport;
    this.now = now;
  }

  async lookup(raw: string): Promise<TaxpayerLookup> {
    if (!isLookupableTaxId(raw)) return { ok: false, code: "invalid", reason: "Indique um NIF válido (letras, números e hífen)." };
    const taxId = normalizeTaxId(raw);

    const cached = this.cache.get(taxId);
    if (cached && this.now() - cached.at < cached.ttl) return cached.result.ok ? { ...cached.result, cached: true } : cached.result;

    const pending = this.inFlight.get(taxId);
    if (pending) return pending;

    this.recent = this.recent.filter((t) => this.now() - t < RATE_WINDOW_MS);
    if (this.recent.length >= RATE_LIMIT_MAX) return { ok: false, code: "busy", reason: "Muitas consultas seguidas. Tente de novo dentro de um minuto." };
    this.recent.push(this.now());

    const request = this.query(taxId).finally(() => this.inFlight.delete(taxId));
    this.inFlight.set(taxId, request);
    return request;
  }

  private async query(taxId: string): Promise<TaxpayerLookup> {
    try {
      const page = await this.transport({ method: "GET", url: NIF_PAGE_URL, headers: { "User-Agent": USER_AGENT, Accept: "text/html" } });
      if (page.status !== 200) return UNAVAILABLE;
      const viewState = extractViewState(page.body);
      if (!viewState) return { ok: false, code: "unavailable", reason: "A página de consulta do portal mudou. Preencha os dados à mão." };

      const cookie = page.setCookies.map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
      const res = await this.transport({
        method: "POST",
        url: NIF_AJAX_URL,
        headers: {
          "User-Agent": USER_AGENT,
          // O portal responde vazio se o Accept não incluir */* (é o valor que o browser envia).
          Accept: "application/xml, text/xml, */*; q=0.01",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "Faces-Request": "partial/ajax",
          "X-Requested-With": "XMLHttpRequest",
          Referer: NIF_PAGE_URL,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: nifSearchBody(taxId, viewState),
      });
      if (res.status !== 200) return UNAVAILABLE;

      const parsed = parseNifSearchResponse(res.body, taxId, new Date(this.now()).toISOString());
      if (parsed.ok) return this.remember(taxId, { ok: true, taxpayer: parsed.taxpayer, cached: false }, CACHE_FOUND_MS);
      if (parsed.code === "not_found") return this.remember(taxId, { ok: false, code: "not_found", reason: parsed.reason }, CACHE_NOT_FOUND_MS);
      return { ok: false, code: "unavailable", reason: `${parsed.reason} Preencha os dados à mão.` };
    } catch (e) {
      return e instanceof Error && e.name === "TimeoutError"
        ? { ok: false, code: "unavailable", reason: "O Portal do Contribuinte não respondeu a tempo." }
        : UNAVAILABLE;
    }
  }

  private remember(taxId: string, result: TaxpayerLookup, ttl: number): TaxpayerLookup {
    this.cache.delete(taxId);
    this.cache.set(taxId, { result, at: this.now(), ttl });
    if (this.cache.size > MAX_CACHE_ENTRIES) this.cache.delete(this.cache.keys().next().value!);
    return result;
  }
}
