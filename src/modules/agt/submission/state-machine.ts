/**
 * Estados internos do documento face à AGT [ARQ] e o seu mapeamento para os
 * códigos oficiais [DOC — Consultar Estado: resultCode e documentStatus].
 *
 * Os estados internos NÃO são códigos oficiais. "validated" só é atingido com
 * documentStatus "V" devolvido por obterEstado (ou validationStatus V/P em
 * consultarFactura) — nunca porque o POST de registo devolveu 200.
 */
export type AgtDocumentState =
  | "draft" // rascunho interno, sem número
  | "issued_pending_submission" // emitido internamente, ainda não aceite na recepção da AGT
  | "submitted" // AGT devolveu requestID (só recepção)
  | "pending_validation" // obterEstado: em curso (8) ou prematuro (7)
  | "validated" // documentStatus V
  | "rejected" // documentStatus I — TERMINAL: o número fica queimado (E46); corrige-se com um NOVO documento
  | "correction_required" // pedido recusado na recepção (400, sem requestID): exige revisão humana
  | "cancelled"; // anulação interna segundo regras fiscais (por confirmar, P-LEG-02)

export const AGT_STATE_LABELS: Record<AgtDocumentState, string> = {
  draft: "Rascunho",
  issued_pending_submission: "A aguardar submissão",
  submitted: "Submetido",
  pending_validation: "A aguardar validação",
  validated: "Validado pela AGT",
  rejected: "Rejeitado",
  correction_required: "Correcção necessária",
  cancelled: "Anulado",
};

const TRANSITIONS: Record<AgtDocumentState, readonly AgtDocumentState[]> = {
  draft: ["issued_pending_submission"],
  issued_pending_submission: ["submitted", "correction_required", "cancelled"],
  submitted: ["pending_validation", "validated", "rejected", "issued_pending_submission"],
  pending_validation: ["pending_validation", "validated", "rejected", "issued_pending_submission"],
  validated: ["cancelled"],
  // [DOC] E46: nunca reenviar o mesmo documentNo. A correcção é outro documento,
  // que nasce em `draft` com novo número e `correctionFields(nºRejeitado)`.
  rejected: [],
  // Só para recusas na recepção (o documento não chegou a ser registado — [HIP] P-AGT-03/08).
  correction_required: ["issued_pending_submission", "cancelled"],
  cancelled: [],
};

export class InvalidTransitionError extends Error {
  override name = "InvalidTransitionError";
}

/** Estados alcançáveis a partir de `from` (inclui o próprio). Usado em testes de invariantes. */
export function reachableStates(from: AgtDocumentState): Set<AgtDocumentState> {
  const seen = new Set<AgtDocumentState>([from]);
  const queue = [from];
  while (queue.length) {
    for (const next of TRANSITIONS[queue.shift() as AgtDocumentState]) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

export function canTransition(from: AgtDocumentState, to: AgtDocumentState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: AgtDocumentState, to: AgtDocumentState): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(`Transição não permitida: ${from} → ${to}`);
}

/** [DOC] resultCode de obterEstado. */
export type AgtResultCode = 0 | 1 | 2 | 7 | 8 | 9;

export type RequestOutcome =
  | { kind: "final"; resultCode: 0 | 1 | 2 }
  | { kind: "retry_later"; resultCode: 7 | 8 }
  | { kind: "cancelled"; resultCode: 9 }
  | { kind: "unknown"; raw: unknown };

export function interpretResultCode(raw: unknown): RequestOutcome {
  // I-09: a doc. mostra resultCode como integer e como string.
  const n = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  switch (n) {
    case 0:
    case 1:
    case 2:
      return { kind: "final", resultCode: n };
    case 7:
    case 8:
      return { kind: "retry_later", resultCode: n };
    case 9:
      return { kind: "cancelled", resultCode: 9 };
    default:
      return { kind: "unknown", raw };
  }
}

/** [DOC] documentStatus por documento em documentStatusList: V válida / I inválida. */
export function stateFromDocumentStatus(status: unknown): AgtDocumentState | null {
  if (status === "V") return "validated";
  if (status === "I") return "rejected";
  return null;
}

/**
 * Processamento cancelado (9): o significado não está detalhado na doc.
 * [HIP] Tratamos como "não processado": o documento volta a
 * `issued_pending_submission` para nova submissão com NOVO submissionUUID e o
 * MESMO documentNo (não houve rejeição). Requer confirmação (P-AGT-08).
 */
export const STATE_AFTER_CANCELLED_REQUEST: AgtDocumentState = "issued_pending_submission";

/**
 * [DOC] E46: um documento rejeitado não pode ser reenviado com o mesmo número.
 * A correcção é um NOVO documento com documentStatus "C" e rejectedDocumentNo.
 */
export function correctionFields(rejectedDocumentNo: string) {
  return { documentStatus: "C" as const, rejectedDocumentNo };
}
