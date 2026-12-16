/**
 * Decisões da tarefa de submissão à AGT (puro, sem I/O; D-41, docs/agt/plano-homologacao.md passo 2).
 *
 * Um pedido `registarFactura` leva até 30 documentos e passa por estes estados [ARQ]:
 *   to_send  → à espera de sair (ou de sair outra vez, com o mesmo submissionUUID e o mesmo corpo)
 *   to_poll  → a AGT devolveu o requestID; à espera do resultado por `obterEstado`
 *   done     → resultado final (resultCode 0, 1 ou 2)
 *   refused  → recusado na recepção (400/422 sem requestID): os documentos ficam «correction_required»
 *   cancelled→ processamento cancelado (resultCode 9): os documentos voltam a esperar por um pedido novo
 *   gave_up  → tentativas esgotadas: a reconciliação (consultarFactura/listarFacturas) resolve
 *
 * Fontes: AGT-FE «Registar Factura» e «Consultar Estado» (docs/agt/technical-analysis.md §6), política de
 * consultas em docs/agt/status-polling.md. Os pontos marcados [HIP] são leituras nossas, por confirmar.
 */
import type { AgtHttpResult } from "../http/client.ts";
import { extractErrors, type AgtErrorItem } from "../errors/agt-errors.ts";
import { DEFAULT_POLLING_POLICY, nextPoll, type PollingPolicy, type PollSignal } from "../polling/backoff.ts";
import { interpretResultCode, stateFromDocumentStatus, type AgtDocumentState } from "./state-machine.ts";

export type SubmissionStatus = "to_send" | "to_poll" | "done" | "refused" | "cancelled" | "gave_up";

/** Cópia exacta em SQL: `agt_submission_transition_allowed` (migração 20261207100000_agt_submissions). */
export const SUBMISSION_TRANSITIONS: Record<SubmissionStatus, readonly SubmissionStatus[]> = {
  to_send: ["to_poll", "refused", "gave_up"],
  to_poll: ["done", "cancelled", "gave_up"],
  done: [],
  refused: [],
  cancelled: [],
  gave_up: [],
};

/** Um documento num destes pedidos não entra noutro (o abandonado espera pela reconciliação). */
export const OPEN_SUBMISSION_STATUSES: readonly SubmissionStatus[] = ["to_send", "to_poll", "gave_up"];

/**
 * Política dos envios: a mesma das consultas (60 s, ×2, máximo 30 min, 24 tentativas). A AGT não publica limites
 * (P-AGT-08), por isso os valores são conservadores.
 */
export const DEFAULT_SEND_POLICY: PollingPolicy = DEFAULT_POLLING_POLICY;

/** [DOC] requestID: até 15 caracteres. */
export function readRequestId(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const value = (body as Record<string, unknown>).requestID;
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id.length >= 1 && id.length <= 15 ? id : null;
}

function schedule(attempts: number, signal: PollSignal, reason: string, policy: PollingPolicy, random: () => number) {
  const decision = nextPoll(attempts, signal, policy, random);
  return decision.action === "schedule"
    ? ({ kind: "retry", delayMs: decision.delayMs, signal, reason } as const)
    : ({ kind: "give_up", reason: `${reason}; ${decision.reason}` } as const);
}

function hasCode(errors: readonly AgtErrorItem[], ...codes: string[]) {
  return errors.some((e) => codes.includes(e.code));
}

export type SendDecision =
  | { kind: "accepted"; requestId: string; firstPollInMs: number }
  | { kind: "refused"; errors: AgtErrorItem[] }
  | { kind: "retry"; delayMs: number; signal: PollSignal; reason: string }
  /** Erro de configuração: o pedido fica por enviar, sem contar para o limite, até a configuração ser corrigida. */
  | { kind: "paused"; delayMs: number; reason: string }
  | { kind: "give_up"; reason: string };

/**
 * Erros de configuração no envio (decisão do responsável, 15/12/2026): caminho ou credenciais (401, 403, 404) e
 * assinatura do software ou do pedido e NIF (E08, E39, E40, E94, os mesmos que a consulta trata como configuração).
 * Não são culpa dos documentos, por isso não os abandonam nem os mandam para correcção.
 */
export const SEND_CONFIG_STATUSES: readonly number[] = [401, 403, 404];
export const SEND_CONFIG_CODES: readonly string[] = ["E08", "E39", "E40", "E94"];

/** Intervalo entre tentativas de um envio parado por configuração: o máximo da política (30 minutos), com ±20%. */
function pauseDelay(policy: PollingPolicy, random: () => number): number {
  return Math.round(policy.maxDelayMs * (1 + (random() * 0.4 - 0.2)));
}

/**
 * Depois de um envio. `attempts` conta os envios já feitos, incluindo este, sem os parados por configuração.
 *
 * - 200 com requestID: recebido (só recepção; ainda não é validação).
 * - Erro com requestID: pedido repetido; a AGT devolve o requestID original [DOC]. Conta como recebido.
 * - 400 ou 422 sem requestID: recusado na recepção (estrutura, assinatura, NIF). Os documentos precisam de revisão.
 * - 429, E97 ou E98: abrandar. 5xx, rede e tempo esgotado: o problema não é do documento (servidor), por isso
 *   tenta outra vez com o MESMO pedido até esgotar [ARQ].
 * - 401, 403, 404, E08, E39, E40 ou E94: configuração. Fica parado e tenta de 30 em 30 minutos, sem limite, até a
 *   configuração ser corrigida; nunca é abandonado nem recusado por isto.
 * - 200 sem requestID: resposta inesperada; tenta outra vez com o mesmo pedido [HIP].
 */
export function decideAfterSend(
  result: AgtHttpResult,
  attempts: number,
  policy: PollingPolicy = DEFAULT_SEND_POLICY,
  random: () => number = Math.random,
): SendDecision {
  if (result.kind === "ok" || result.kind === "agt_error") {
    const requestId = readRequestId(result.body);
    if (requestId) {
      const first = nextPoll(0, "in_progress", DEFAULT_POLLING_POLICY, random);
      return { kind: "accepted", requestId, firstPollInMs: first.action === "schedule" ? first.delayMs : DEFAULT_POLLING_POLICY.initialDelayMs };
    }
  }
  switch (result.kind) {
    case "ok":
      return schedule(attempts, "transient_failure", "resposta 200 sem requestID", policy, random);
    case "network_error":
      return schedule(attempts, "transient_failure", "erro de rede", policy, random);
    case "timeout":
      return schedule(attempts, "transient_failure", "tempo esgotado", policy, random);
    case "agt_error": {
      if (result.status === 429 || hasCode(result.errors, "E97", "E98")) {
        return schedule(attempts, "throttled", `HTTP ${result.status}, a AGT pede para abrandar`, policy, random);
      }
      if (SEND_CONFIG_STATUSES.includes(result.status) || hasCode(result.errors, ...SEND_CONFIG_CODES)) {
        const codes = result.errors.map((e) => e.code).filter((c) => SEND_CONFIG_CODES.includes(c));
        return { kind: "paused", delayMs: pauseDelay(policy, random), reason: `HTTP ${result.status}${codes.length ? ` (${codes.join(", ")})` : ""}: configuração` };
      }
      if (result.status === 400 || result.status === 422) return { kind: "refused", errors: result.errors };
      return schedule(attempts, "transient_failure", `HTTP ${result.status}`, policy, random);
    }
  }
}

export type DocumentResult = {
  documentNo: string;
  /** V ou I, tal como veio; nulo se a AGT mandou outra coisa. */
  status: "V" | "I" | null;
  errors: AgtErrorItem[];
};

export type PollDecision =
  | { kind: "final"; resultCode: 0 | 1 | 2; documents: DocumentResult[] }
  | { kind: "cancelled" }
  | { kind: "retry"; delayMs: number; signal: PollSignal; reason: string; agtSaysPending: boolean }
  | { kind: "give_up"; reason: string };

/** [DOC] statusResult.documentStatusList[]: { documentNo, documentStatus V/I, errorList[] }. */
export function readDocumentStatusList(body: unknown): DocumentResult[] {
  if (!body || typeof body !== "object") return [];
  const list = (body as Record<string, unknown>).documentStatusList;
  if (!Array.isArray(list)) return [];
  const out: DocumentResult[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (typeof r.documentNo !== "string" || r.documentNo.trim() === "") continue;
    const status = r.documentStatus === "V" || r.documentStatus === "I" ? r.documentStatus : null;
    out.push({ documentNo: r.documentNo, status, errors: extractErrors(item) });
  }
  return out;
}

/**
 * Depois de uma consulta de estado. `attempts` conta as consultas já feitas, incluindo esta.
 *
 * - resultCode 0, 1 ou 2: resultado final, documento a documento.
 * - resultCode 8 (em curso) e 422 E96 (ainda em processamento): consultar mais tarde.
 * - resultCode 7, E97, E98 e 429: consultar mais tarde, mais devagar.
 * - resultCode 9: processamento cancelado.
 * - Outra coisa (rede, 5xx, 4xx, código desconhecido): consultar mais tarde até esgotar [ARQ].
 */
export function decideAfterPoll(
  result: AgtHttpResult,
  attempts: number,
  policy: PollingPolicy = DEFAULT_POLLING_POLICY,
  random: () => number = Math.random,
): PollDecision {
  const retry = (signal: PollSignal, reason: string, agtSaysPending = false): PollDecision => {
    const d = schedule(attempts, signal, reason, policy, random);
    return d.kind === "retry" ? { ...d, agtSaysPending } : d;
  };
  switch (result.kind) {
    case "network_error":
      return retry("transient_failure", "erro de rede");
    case "timeout":
      return retry("transient_failure", "tempo esgotado");
    case "agt_error":
      if (result.status === 429 || hasCode(result.errors, "E97", "E98")) return retry("throttled", `HTTP ${result.status}, a AGT pede para abrandar`, true);
      if (result.status === 422 && hasCode(result.errors, "E96")) return retry("in_progress", "ainda em processamento (E96)", true);
      return retry("transient_failure", `HTTP ${result.status}`);
    case "ok": {
      const outcome = interpretResultCode((result.body as Record<string, unknown> | null)?.resultCode);
      switch (outcome.kind) {
        case "final":
          return { kind: "final", resultCode: outcome.resultCode, documents: readDocumentStatusList(result.body) };
        case "retry_later":
          return outcome.resultCode === 7 ? retry("throttled", "resultCode 7 (consulta prematura)", true) : retry("in_progress", "resultCode 8 (em curso)", true);
        case "cancelled":
          return { kind: "cancelled" };
        case "unknown":
          return retry("transient_failure", "resultCode desconhecido");
      }
    }
  }
}

/**
 * Estado do documento depois do resultado final. Nulo = fica como está e a reconciliação resolve.
 *
 * [HIP] E09 («Factura já consta no repositório») com documentStatus I quer dizer que o documento já foi
 * registado noutro pedido (a AGT indica o `successRequestID`). Não se marca como rejeitado, porque isso queimaria
 * um número que a AGT aceitou; fica para a reconciliação com `consultarFactura`.
 */
export function documentStateAfterFinal(result: DocumentResult | undefined): AgtDocumentState | null {
  if (!result || result.status === null) return null;
  if (result.status === "I" && hasCode(result.errors, "E09")) return null;
  return stateFromDocumentStatus(result.status);
}

/** Erros da recepção que tocam um documento: os que trazem o seu documentNo e os que não trazem nenhum. */
export function refusalErrorsFor(documentNo: string, errors: readonly AgtErrorItem[]): AgtErrorItem[] {
  return errors.filter((e) => !e.documentNo || e.documentNo === documentNo);
}

/** Forma guardada na base: código e descrição oficiais, o documentNo e o item original. */
export function storedErrors(errors: readonly AgtErrorItem[]) {
  return errors.map((e) => ({ code: e.code, description: e.description, ...(e.documentNo ? { documentNo: e.documentNo } : {}), raw: e.raw ?? null }));
}
