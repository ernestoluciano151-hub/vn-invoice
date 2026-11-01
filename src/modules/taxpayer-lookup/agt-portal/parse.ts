/**
 * Leitura da consulta pública de NIF do Portal do Contribuinte (AGT).
 *
 * [OBSERVADO, 01/11/2026] A página `/consultar-nif-do-contribuinte` tem um
 * formulário JSF (PrimeFaces) sem CAPTCHA. "Pesquisar" faz um POST AJAX a
 * `/consultar-headNifId-do-contribuinte` e recebe um `<partial-response>` XML
 * com o painel `showpanelNIF`: pares de `<label>` (título a negrito, valor a
 * seguir). Um NIF inexistente devolve a mensagem "NIF não encontrado".
 * Não é um serviço oferecido pela AGT a outros sistemas: o formato pode mudar
 * sem aviso, por isso a leitura é estrita e qualquer desvio é tratado como falha.
 */
import type { TaxpayerInfo } from "../types.ts";

export const PORTAL_BASE_URL = "https://portaldocontribuinte.minfin.gov.ao";
export const NIF_PAGE_URL = `${PORTAL_BASE_URL}/consultar-nif-do-contribuinte`;
export const NIF_AJAX_URL = `${PORTAL_BASE_URL}/consultar-headNifId-do-contribuinte`;

const FORM_ID = "j_id_2x";
const SEARCH_BUTTON_ID = `${FORM_ID}:j_id_34`;
const RESULT_PANEL_ID = "showpanelNIF";

export function extractViewState(html: string): string | null {
  for (const tag of html.match(/<input\b[^>]*>/gi) ?? []) {
    if (!/name="javax\.faces\.ViewState"/.test(tag)) continue;
    const value = /\bvalue="([^"]+)"/.exec(tag)?.[1];
    if (value) return value;
  }
  return null;
}

/** Campos do formulário tal como o PrimeFaces os envia ao carregar em "Pesquisar". */
export function nifSearchBody(taxId: string, viewState: string): string {
  return new URLSearchParams({
    "javax.faces.partial.ajax": "true",
    "javax.faces.source": SEARCH_BUTTON_ID,
    "javax.faces.partial.execute": FORM_ID,
    "javax.faces.partial.render": RESULT_PANEL_ID,
    [SEARCH_BUTTON_ID]: SEARCH_BUTTON_ID,
    [`${FORM_ID}_SUBMIT`]: "1",
    [`${FORM_ID}:txtNIFNumber`]: taxId,
    "javax.faces.ViewState": viewState,
  }).toString();
}

export type NifParseResult =
  | { ok: true; taxpayer: TaxpayerInfo }
  | { ok: false; code: "not_found" | "unexpected"; reason: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
// Letras acentuadas (&atilde;, &Ccedil;, ...): letra + sinal diacrítico.
const ACCENTS: Record<string, string> = { acute: "́", grave: "̀", circ: "̂", tilde: "̃", uml: "̈", cedil: "̧" };

function decode(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      const accent = /^([a-z])(acute|grave|circ|tilde|uml|cedil)$/i.exec(e);
      return accent ? accent[1] + ACCENTS[accent[2].toLowerCase()] : (ENTITIES[e.toLowerCase()] ?? m);
    })
    .normalize("NFC");
}

const text = (html: string) => decode(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

/** Título no portal → campo. O título vazio é o da residência fiscal (o portal tem-no comentado). */
const FIELDS: Record<string, keyof TaxpayerInfo> = {
  "NIF": "taxId",
  "Nome": "name",
  "Tipo": "kind",
  "Estado": "status",
  "Inadimplente": "defaulting",
  "Regime de IVA": "vatRegime",
  "": "residence",
};

function panelHtml(xml: string): string | null {
  const re = new RegExp(`<update id="${RESULT_PANEL_ID}"><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></update>`);
  return re.exec(xml)?.[1] ?? null;
}

function portalMessages(xml: string): string[] {
  return [...xml.matchAll(/detail:"([^"]*)"/g)].map((m) => decode(m[1]).trim()).filter(Boolean);
}

export function parseNifSearchResponse(xml: string, taxId: string, fetchedAt: string): NifParseResult {
  if (!xml.includes("<partial-response")) return { ok: false, code: "unexpected", reason: "Resposta do portal em formato inesperado." };
  const messages = portalMessages(xml);
  const panel = panelHtml(xml);
  if (panel === null) return { ok: false, code: "unexpected", reason: "O portal não devolveu o resultado da consulta." };

  const values: Partial<Record<keyof TaxpayerInfo, string>> = {};
  let pendingField: keyof TaxpayerInfo | null | undefined;
  for (const [, attrs, inner] of panel.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)) {
    const content = text(inner);
    if (/\bbold\b/.test(attrs)) {
      pendingField = FIELDS[content.replace(/:$/, "").trim()] ?? null;
    } else if (pendingField !== undefined) {
      if (pendingField) values[pendingField] = content;
      pendingField = undefined;
    }
  }

  if (!values.taxId) {
    if (messages.some((m) => /não encontrado/i.test(m))) return { ok: false, code: "not_found", reason: "NIF não encontrado no Portal do Contribuinte." };
    return { ok: false, code: "unexpected", reason: messages[0] ?? "O portal não devolveu dados para este NIF." };
  }
  if (values.taxId.toUpperCase() !== taxId.toUpperCase()) return { ok: false, code: "unexpected", reason: "O portal devolveu dados de outro NIF." };
  if (!values.name) return { ok: false, code: "unexpected", reason: "O portal não devolveu o nome do contribuinte." };

  return {
    ok: true,
    taxpayer: {
      taxId: values.taxId.toUpperCase(),
      name: values.name,
      kind: values.kind ?? "",
      status: values.status ?? "",
      defaulting: values.defaulting ?? "",
      vatRegime: values.vatRegime ?? "",
      residence: values.residence ?? "",
      source: "portal-contribuinte",
      fetchedAt,
    },
  };
}
