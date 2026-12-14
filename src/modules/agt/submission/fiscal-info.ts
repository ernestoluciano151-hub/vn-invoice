/**
 * «Informação fiscal» do detalhe de um documento (F9, docs/agt/architecture.md §6). Puro.
 *
 * Recebe as linhas guardadas (documento, pedidos à AGT e trocas de cada pedido) e devolve só o que se pode
 * mostrar a quem vê o documento: estado, número da AGT, ambiente, cada pedido com o `requestID`, o resultado
 * e os erros oficiais tal como vieram (código e descrição, sem os alterar; docs/agt/errors.md), e um histórico
 * resumido. Nunca passa o corpo assinado, as assinaturas, os cabeçalhos nem as respostas em bruto.
 */
import { AGT_STATE_LABELS, type AgtDocumentState } from "./state-machine.ts";
import type { SubmissionStatus } from "./outcomes.ts";

/** Estados com número da AGT (o rascunho não tem). */
export type AgtIssuedState = Exclude<AgtDocumentState, "draft">;

const ISSUED_STATES: readonly AgtIssuedState[] = [
  "issued_pending_submission",
  "submitted",
  "pending_validation",
  "validated",
  "rejected",
  "correction_required",
  "cancelled",
];

export function isAgtIssuedState(value: unknown): value is AgtIssuedState {
  return typeof value === "string" && (ISSUED_STATES as readonly string[]).includes(value);
}

export type FiscalInfoRows = {
  document: { agtState: string | null; agtDocumentNo: string | null; environment: string | null };
  /** F7: correcção que corrige este documento (se houver) e documento rejeitado que este corrige (se for correcção). */
  correctedBy?: { id: string; number: string | null } | null;
  corrects?: { id: string; agtDocumentNo: string | null } | null;
  /** F7: quem pergunta pode corrigir (D1) e a emissão com número da AGT está aberta para a empresa. */
  mayCorrect?: boolean;
  /** F8: quem pergunta pode consultar na AGT (proprietário ou administrador, emissão da AGT aberta). */
  mayConsult?: boolean;
  /** F8: consultas `consultarFactura` deste documento (`agt_document_check`), em qualquer ordem. */
  checks?: { createdAt: Date; decision: string; validationStatus: string | null }[];
  /** QR da AGT do documento, já em imagem, para o papel do navegador (o mesmo do PDF arquivado). */
  qr?: AgtPaperQr | null;
  submissions: {
    createdAt: Date;
    status: string;
    requestId: string | null;
    documentStatus: string | null;
    errors: unknown;
    events: { service: string; outcome: string; httpStatus: number | null; createdAt: Date }[];
  }[];
};

export type AgtOfficialError = { code: string; description: string };
export type AgtPaperQr = { dataUrl: string; logoDataUrl: string | null };

export type FiscalInfoView = {
  state: AgtIssuedState;
  stateLabel: string;
  /** Frase para a pessoa: o que o estado quer dizer e o que fazer. */
  explanation: string;
  agtDocumentNo: string;
  /** «homologation» é o ambiente de testes da AGT: a interface di-lo sempre. */
  environment: "homologation" | "production" | null;
  submissions: {
    at: string;
    requestId: string | null;
    statusLabel: string;
    result: "V" | "I" | null;
    errors: AgtOfficialError[];
  }[];
  /** Histórico resumido, do mais recente para o mais antigo. */
  events: { at: string; label: string }[];
  /** F7: rascunho ou documento emitido que corrige este (rejeitado). */
  correctedBy: { id: string; number: string | null } | null;
  /** F7: documento rejeitado que este corrige. */
  corrects: { id: string; agtDocumentNo: string | null } | null;
  /** F7: mostra o botão «Corrigir»: rejeitado, ainda sem correcção, e quem pergunta pode corrigir. */
  canCorrect: boolean;
  /** F8: a AGT respondeu P (válida com penalização) na consulta mais recente que validou o documento. */
  penalty: boolean;
  /** F8: a consulta mais recente não confirmou o documento (E93, resposta por rever ou configuração) e ele continua à espera. */
  needsReview: boolean;
  /** F8: mostra o botão «Consultar na AGT». */
  canConsult: boolean;
  /** QR da AGT para o papel do navegador (decisão de 14/12/2026: desde a emissão). */
  qr: AgtPaperQr | null;
};

/** Quantas trocas com a AGT o histórico mostra (as consultas de estado podem ser dezenas). */
export const FISCAL_INFO_MAX_EVENTS = 20;

const EXPLANATION: Record<AgtIssuedState, string> = {
  issued_pending_submission: "Ainda não foi enviado à AGT.",
  submitted: "A AGT recebeu o documento e ainda não deu o resultado.",
  pending_validation: "A AGT está a validar o documento.",
  validated: "A AGT validou este documento.",
  rejected:
    "A AGT considerou este documento inválido. O número não volta a ser usado: a correcção faz-se com um documento novo, com outro número.",
  correction_required: "A AGT recusou o envio deste documento. Os erros que indicou estão abaixo.",
  cancelled: "Este documento está anulado.",
};

const SUBMISSION_LABEL: Record<SubmissionStatus, string> = {
  to_send: "Por enviar",
  to_poll: "Recebido pela AGT, à espera do resultado",
  done: "Resultado recebido",
  refused: "Recusado na recepção",
  cancelled: "Cancelado pela AGT",
  gave_up: "Sem resultado depois de várias tentativas",
};

function submissionLabel(status: string): string {
  return (SUBMISSION_LABEL as Record<string, string>)[status] ?? "Estado desconhecido";
}

function eventLabel(e: { service: string; outcome: string; httpStatus: number | null }): string {
  const sending = e.service === "registarFactura";
  if (e.outcome === "network_error" || e.outcome === "timeout") return "Sem resposta da AGT; tenta-se de novo";
  if (e.outcome === "ok") return sending ? "Enviado à AGT" : "Estado consultado na AGT";
  if (e.httpStatus === 429) return "A AGT pediu para esperar";
  return sending ? "A AGT respondeu ao envio com erros" : "A AGT respondeu à consulta com erros";
}

const PENALTY_EXPLANATION =
  "A AGT validou este documento com penalização: foi comunicado com mais de 24 horas de atraso e sem contingência aprovada pela AGT.";
const REVIEW_EXPLANATION =
  "Na última consulta, a AGT não confirmou este documento. Vamos rever o caso; não precisa de fazer nada por agora.";

/** Estados à espera de resultado: só aí uma consulta sem confirmação pede revisão. */
const WAITING_STATES: readonly AgtIssuedState[] = ["issued_pending_submission", "submitted", "pending_validation"];

function checkLabel(c: { decision: string; validationStatus: string | null }): string {
  switch (c.decision) {
    case "validated":
      return c.validationStatus === "P" ? "Consultado na AGT: válido com penalização" : "Consultado na AGT: válido";
    case "unknown":
      return "Consultado na AGT: documento desconhecido";
    case "unexpected":
      return "Consultado na AGT: resposta por rever";
    case "config_error":
      return "A AGT recusou a consulta";
    default:
      return "Consulta sem resposta da AGT; tenta-se de novo";
  }
}

/** Erros oficiais guardados (`storedErrors`): só código e descrição em texto; o resto (incluindo `raw`) fica de fora. */
export function officialErrors(stored: unknown): AgtOfficialError[] {
  if (!Array.isArray(stored)) return [];
  const out: AgtOfficialError[] = [];
  for (const item of stored) {
    if (typeof item !== "object" || item === null) continue;
    const { code, description } = item as Record<string, unknown>;
    if (typeof code !== "string" || !code.trim()) continue;
    out.push({ code: code.trim(), description: typeof description === "string" ? description : "" });
  }
  return out;
}

/** Nulo quando o documento não tem número da AGT (pró-forma, rascunho, tudo o que existe hoje em produção). */
export function buildFiscalInfo(rows: FiscalInfoRows): FiscalInfoView | null {
  const { agtState, agtDocumentNo, environment } = rows.document;
  if (!isAgtIssuedState(agtState) || !agtDocumentNo) return null;
  const newestFirst = [...rows.submissions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const checks = [...(rows.checks ?? [])].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const events = [
    ...newestFirst.flatMap((s) => s.events).map((e) => ({ createdAt: e.createdAt, label: eventLabel(e) })),
    ...checks.map((c) => ({ createdAt: c.createdAt, label: checkLabel(c) })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, FISCAL_INFO_MAX_EVENTS)
    .map((e) => ({ at: e.createdAt.toISOString(), label: e.label }));
  const lastValidated = checks.find((c) => c.decision === "validated");
  const penalty = agtState === "validated" && lastValidated?.validationStatus === "P";
  const latest = checks[0];
  const needsReview =
    WAITING_STATES.includes(agtState) && latest !== undefined && ["unknown", "unexpected", "config_error"].includes(latest.decision);
  const explanation = penalty ? PENALTY_EXPLANATION : needsReview ? REVIEW_EXPLANATION : EXPLANATION[agtState];
  return {
    state: agtState,
    stateLabel: AGT_STATE_LABELS[agtState],
    explanation,
    agtDocumentNo,
    environment: environment === "homologation" || environment === "production" ? environment : null,
    submissions: newestFirst.map((s) => ({
      at: s.createdAt.toISOString(),
      requestId: s.requestId,
      statusLabel: submissionLabel(s.status),
      result: s.documentStatus === "V" || s.documentStatus === "I" ? s.documentStatus : null,
      errors: officialErrors(s.errors),
    })),
    events,
    correctedBy: rows.correctedBy ?? null,
    corrects: rows.corrects ?? null,
    canCorrect: agtState === "rejected" && !rows.correctedBy && rows.mayCorrect === true,
    penalty,
    needsReview,
    canConsult: rows.mayConsult === true,
    qr: rows.qr ?? null,
  };
}
