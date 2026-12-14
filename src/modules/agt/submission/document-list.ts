/**
 * Reconciliação com `listarFacturas` (F8 parte 2, docs/agt/plano-homologacao.md). Puro, sem I/O.
 *
 * Fonte: AGT-FE v2 «Listar Facturas Electrónicas» (lida a 14/12/2026, docs/agt/technical-analysis.md §6.4):
 * - pedido com `queryStartDate`, `queryEndDate`, `tipoListagem` (EMITIDAS), `page` (≥ 0) e `size` (≥ 1);
 * - 200 com `documentListResult` {`documentResultCount`, `documentResultList`}, no máximo 10 por página; cada um com
 *   `documentInfo` (número, data, tipo, estado N/C…), `referenceList`, `paymentList` e `customerAcceptance` V/N/R;
 * - 422 E94 (NIF diferente), 429 E98 (demasiadas solicitações), 400 E96 (estrutura); E08, E31 e E39 (assinatura
 *   do software).
 *
 * A lista diz só que a AGT tem o documento registado: não traz o estado de validação (V/P) do `consultarFactura`.
 * Por isso nada aqui muda o estado de um documento. As diferenças vão a revisão (decisão do responsável,
 * 14/12/2026), como o E93 da consulta.
 *
 * [AMB] A v1 devolvia `documentNo` e `documentDate` direto em cada entrada; a v2 põe-nos em `documentInfo`. Lê-se
 * os dois. [AMB] I-28: a assinatura pede «requestedPage», mas o campo do pedido chama-se `page` (configurável).
 */
import type { AgtHttpResult } from "../http/client.ts";
import { extractErrors, type AgtErrorItem } from "../errors/agt-errors.ts";

/** Máximo de documentos por página na v2. */
export const LIST_PAGE_SIZE = 10;
/** Páginas por dia e empresa numa volta: acima disto o dia fica incompleto, para não provocar o E98. */
export const LIST_MAX_PAGES = 20;
/** Dias que se esperam antes de reconciliar um dia, para os pedidos desse dia terem acabado. */
export const LIST_SETTLE_DAYS = 2;
/** Quantos dias para trás se recuperam numa volta, quando a tarefa esteve parada. */
export const LIST_LOOKBACK_DAYS = 7;
/** Intervalo mínimo entre duas tentativas do mesmo dia (docs/agt/status-polling.md: diária). */
export const LIST_RETRY_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type ListedDocument = {
  documentNo: string;
  documentDate: string | null;
  documentType: string | null;
  documentStatus: string | null;
  customerAcceptance: "V" | "N" | "R" | null;
};

export type ListPageDecision =
  /** Página lida: o total que a AGT diz ter encontrado e os documentos desta página. */
  | { kind: "page"; count: number; documents: ListedDocument[] }
  /** Rede, tempo esgotado, 5xx, 404, 429, E97 ou E98: tenta-se noutro dia. */
  | { kind: "retry"; reason: string }
  /** NIF diferente, assinaturas, estrutura do pedido, 401 ou 403: o problema é da configuração. */
  | { kind: "config_error"; errors: AgtErrorItem[] }
  /** Resposta sem o total ou sem a lista: o dia fica por reconciliar. */
  | { kind: "unexpected"; reason: string };

const CONFIG_CODES = ["E94", "E96", "E08", "E31", "E39", "E40"];
const THROTTLE_CODES = ["E97", "E98"];

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function listedDocument(entry: unknown): ListedDocument | null {
  const e = asObject(entry);
  if (!e) return null;
  const info = asObject(e.documentInfo) ?? e;
  const documentNo = text(info.documentNo);
  if (!documentNo) return null;
  const acceptance = text(e.customerAcceptance);
  return {
    documentNo,
    documentDate: text(info.documentDate),
    documentType: text(info.documentType),
    documentStatus: text(info.documentStatus),
    customerAcceptance: acceptance === "V" || acceptance === "N" || acceptance === "R" ? acceptance : null,
  };
}

export function decideListPage(result: AgtHttpResult): ListPageDecision {
  switch (result.kind) {
    case "network_error":
      return { kind: "retry", reason: "erro de rede" };
    case "timeout":
      return { kind: "retry", reason: "tempo esgotado" };
    case "agt_error":
    case "ok": {
      const errors = result.kind === "agt_error" ? result.errors : extractErrors(result.body, result.status);
      const has = (codes: string[]) => errors.some((e) => codes.includes(e.code));
      if (result.status === 429 || has(THROTTLE_CODES)) return { kind: "retry", reason: `HTTP ${result.status}, a AGT pede para abrandar` };
      if (has(CONFIG_CODES)) return { kind: "config_error", errors };
      if (result.kind === "agt_error") {
        if (result.status === 401 || result.status === 403) return { kind: "config_error", errors };
        return { kind: "retry", reason: `HTTP ${result.status}` };
      }
      const body = asObject(result.body);
      const r = asObject(body?.documentListResult) ?? body;
      if (!r) return { kind: "unexpected", reason: "resposta sem conteúdo" };
      const count = r.documentResultCount;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return { kind: "unexpected", reason: "resposta sem o número de documentos" };
      const list = r.documentResultList ?? [];
      if (!Array.isArray(list)) return { kind: "unexpected", reason: "resposta sem a lista de documentos" };
      const documents: ListedDocument[] = [];
      for (const entry of list) {
        const doc = listedDocument(entry);
        if (!doc) return { kind: "unexpected", reason: "documento da lista sem número" };
        documents.push(doc);
      }
      if (documents.length > LIST_PAGE_SIZE) return { kind: "unexpected", reason: "página com mais documentos do que o pedido" };
      return { kind: "page", count, documents };
    }
  }
}

/** Páginas que faltam pedir, contando a primeira (página 0). */
export function pageCount(count: number): number {
  return Math.max(1, Math.ceil(count / LIST_PAGE_SIZE));
}

/** Um documento nosso desse dia, com número da AGT deste ambiente. */
export type OurDocument = { documentNo: string; issueDate: string; agtState: string | null };

export type ListDifference =
  /** A AGT tem um número que nós não temos: outro programa ou outra pessoa a usar a série. O mais grave. */
  | { kind: "only_at_agt"; documentNo: string; agtDate: string | null }
  /** O número é nosso, mas com outra data de emissão. */
  | { kind: "date_mismatch"; documentNo: string; ourDate: string; agtDate: string | null }
  /** Validámos o documento e a AGT não o lista. */
  | { kind: "validated_missing"; documentNo: string }
  /** Rejeitado ou recusado na recepção, e a AGT lista-o. */
  | { kind: "listed_not_registered"; documentNo: string; agtState: string };

/** Cópia exacta em SQL: `agt_document_list_check_differences_check` (migração 20261214100000). */
export const LIST_DIFFERENCE_KINDS = ["only_at_agt", "date_mismatch", "validated_missing", "listed_not_registered"] as const;

/**
 * Compara a lista da AGT de um dia com os nossos documentos desse dia. `elsewhere` diz a data de emissão dos
 * números da lista que não são deste dia mas existem na empresa (procurados pelo número). Um documento pendente
 * que aparece na lista não é diferença: a consulta diária (`consultarFactura`) trata dele.
 */
export function compareDay(day: string, listed: readonly ListedDocument[], ours: readonly OurDocument[], elsewhere: ReadonlyMap<string, string>): ListDifference[] {
  const differences: ListDifference[] = [];
  const ourByNo = new Map(ours.map((d) => [d.documentNo, d]));
  const listedNos = new Set(listed.map((d) => d.documentNo));
  for (const doc of listed) {
    const ourDoc = ourByNo.get(doc.documentNo);
    if (!ourDoc) {
      const otherDate = elsewhere.get(doc.documentNo);
      differences.push(
        otherDate === undefined
          ? { kind: "only_at_agt", documentNo: doc.documentNo, agtDate: doc.documentDate }
          : { kind: "date_mismatch", documentNo: doc.documentNo, ourDate: otherDate, agtDate: doc.documentDate },
      );
      continue;
    }
    if (doc.documentDate && doc.documentDate !== day) {
      differences.push({ kind: "date_mismatch", documentNo: doc.documentNo, ourDate: ourDoc.issueDate, agtDate: doc.documentDate });
    }
    if (ourDoc.agtState === "rejected" || ourDoc.agtState === "correction_required") {
      differences.push({ kind: "listed_not_registered", documentNo: doc.documentNo, agtState: ourDoc.agtState });
    }
  }
  for (const doc of ours) {
    if (doc.agtState === "validated" && !listedNos.has(doc.documentNo)) differences.push({ kind: "validated_missing", documentNo: doc.documentNo });
  }
  return differences;
}

/** Dia (AAAA-MM-DD) somado de `days` dias, sem fuso: as datas fiscais já vêm em hora de Luanda. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Dias a reconciliar nesta volta, do mais antigo para o mais recente: de `firstDay` (o dia da primeira série deste
 * ambiente) ou de há `LIST_LOOKBACK_DAYS` dias, o que for mais recente, até há `LIST_SETTLE_DAYS` dias; sem os já
 * reconciliados nem os tentados nas últimas 24 horas.
 */
export function daysToList(today: string, firstDay: string, done: ReadonlySet<string>, triedRecently: ReadonlySet<string>): string[] {
  const last = addDays(today, -LIST_SETTLE_DAYS);
  const lookback = addDays(last, -(LIST_LOOKBACK_DAYS - 1));
  const start = firstDay > lookback ? firstDay : lookback;
  const days: string[] = [];
  for (let day = start; day <= last; day = addDays(day, 1)) {
    if (!done.has(day) && !triedRecently.has(day)) days.push(day);
  }
  return days;
}
