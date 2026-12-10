/**
 * Decisão depois de um `consultarFactura` (F8, docs/agt/plano-homologacao.md). Puro, sem I/O.
 *
 * Fonte: AGT-FE v2 «Consultar Factura» (lida a 10/12/2026, docs/agt/technical-analysis.md §6.3):
 * - 200 com `statusFEResult`: `validationStatus` V (factura válida) ou P (válida com penalização: enviada com mais de
 *   24 h de atraso e sem contingência aprovada pela AGT). Fica vazio se houver anulação posterior.
 * - 400 E93: documento desconhecido. 422 E94: NIF diferente. 429 E98: demasiadas solicitações.
 * - E08, E39 e E40: assinaturas que não batem.
 *
 * [AMB] I-23: a resposta está descrita de duas formas (exemplo com `documentStatus` e `documentStatusList`, tabela
 * com `statusFEResult`). Lê-se a tabela, no topo ou dentro de `statusResult`/`statusFEResult`, e tolera-se o resto.
 * [AMB] A página não diz o que a consulta devolve para um documento rejeitado; por isso o E93 nunca muda o estado
 * sozinho (decisão do responsável, 10/12/2026: fica e vai a revisão).
 */
import type { AgtHttpResult } from "../http/client.ts";
import { extractErrors, type AgtErrorItem } from "../errors/agt-errors.ts";
import type { AgtDocumentState } from "./state-machine.ts";

/** Cópia exacta em SQL: `agt_document_check_decision_check` (migração 20261210100000_agt_document_check). */
export const CONSULT_DECISIONS = ["validated", "unknown", "unexpected", "retry", "config_error"] as const;
export type ConsultDecisionKind = (typeof CONSULT_DECISIONS)[number];

export type ConsultDecision =
  /** A AGT tem o documento como válido (V) ou válido com penalização (P). */
  | { kind: "validated"; validationStatus: "V" | "P"; customerAcceptance: "V" | "N" | "R" | null }
  /** E93: a AGT não conhece o documento. O estado fica e o documento vai a revisão. */
  | { kind: "unknown"; errors: AgtErrorItem[] }
  /** Resposta sem estado de validação, de outro documento ou que não se percebe. Vai a revisão. */
  | { kind: "unexpected"; reason: string }
  /** Rede, tempo esgotado, 5xx, 429, E97 ou E98: tenta-se noutra volta. */
  | { kind: "retry"; reason: string }
  /** NIF diferente ou assinaturas que não batem: o problema é da configuração, não do documento. */
  | { kind: "config_error"; errors: AgtErrorItem[] };

const CONFIG_CODES = ["E94", "E08", "E39", "E40"];
const THROTTLE_CODES = ["E97", "E98"];

function pickResult(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  for (const key of ["statusFEResult", "statusResult"]) {
    const inner = b[key];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) return inner as Record<string, unknown>;
  }
  return b;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/**
 * `documentNo` é o que foi consultado. Se a resposta traz outro, não se usa: pode ser de outro documento.
 */
export function decideAfterConsult(result: AgtHttpResult, documentNo: string): ConsultDecision {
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
      if (has(["E93"])) return { kind: "unknown", errors };
      if (result.kind === "agt_error") {
        // 401, 403 e 404 são do caminho ou das credenciais; 5xx é do servidor. Nada disto diz algo do documento.
        if (result.status === 401 || result.status === 403) return { kind: "config_error", errors };
        return { kind: "retry", reason: `HTTP ${result.status}` };
      }
      const r = pickResult(result.body);
      if (!r) return { kind: "unexpected", reason: "resposta sem conteúdo" };
      const answered = typeof r.documentNo === "string" ? r.documentNo.trim() : "";
      if (answered && answered !== documentNo) return { kind: "unexpected", reason: "a resposta é de outro documento" };
      const validationStatus = oneOf(r.validationStatus, ["V", "P"] as const);
      if (!validationStatus) return { kind: "unexpected", reason: "resposta sem estado de validação (V ou P)" };
      return { kind: "validated", validationStatus, customerAcceptance: oneOf(r.customerAcceptance, ["V", "N", "R"] as const) };
    }
  }
}

/**
 * Estados de onde a consulta pode levar o documento a «validated». Os outros só registam a consulta: um rejeitado
 * nunca muda (E46) e um validado já está.
 */
export const CONSULT_PROMOTES_FROM: readonly AgtDocumentState[] = ["issued_pending_submission", "submitted", "pending_validation"];

/**
 * Passos pela máquina de estados até «validated» (cada um permitido pelo trigger `document_guard`). Nulo quando a
 * consulta não muda o estado.
 */
export function promotionSteps(from: string | null): AgtDocumentState[] | null {
  switch (from) {
    case "issued_pending_submission":
      return ["submitted", "validated"];
    case "submitted":
    case "pending_validation":
      return ["validated"];
    default:
      return null;
  }
}

/** Intervalo mínimo entre consultas automáticas ao mesmo documento (docs/agt/status-polling.md: diária). */
export const AUTOMATIC_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Intervalo mínimo entre consultas manuais ao mesmo documento, para não provocar o E98. */
export const MANUAL_CHECK_INTERVAL_MS = 60 * 1000;
