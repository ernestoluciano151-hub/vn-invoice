/**
 * Revisão AGT no backoffice (F8, plano-homologacao.md). Puro, sem base nem rede.
 *
 * Junta o que a tarefa deixou «para revisão» e que até aqui só ficava na base e no registo do servidor:
 * - pedidos sem resultado (`gave_up`) com documentos ainda à espera;
 * - documentos à espera cuja consulta mais recente (`consultarFactura`) não os confirmou (E93, resposta por rever
 *   ou consulta recusada), com os erros oficiais tal como vieram;
 * - diferenças da lista diária (`listarFacturas`);
 * - dias da lista que ainda não ficaram completos.
 *
 * Só leitura: nada aqui muda o estado de um documento nem apaga registos. Um caso sai da revisão quando o próprio
 * registo o resolve (o documento deixa de estar à espera, o dia fica completo). As diferenças da lista ficam,
 * porque a tabela é só de acrescentar; a página mostra as mais recentes.
 */
import { extractErrors } from "../errors/agt-errors.ts";
import { LIST_DIFFERENCE_KINDS, type ListDifference } from "./document-list.ts";
import { AGT_STATE_LABELS, type AgtDocumentState } from "./state-machine.ts";

export type AgtEnvironmentName = "homologation" | "production";

type Company = { tenantId: string; companyName: string; environment: string };

export type AgtReviewRows = {
  abandoned: (Company & {
    submissionUuid: string;
    taxRegistrationNumber: string;
    requestId: string | null;
    sendAttempts: number;
    pollAttempts: number;
    createdAt: Date;
    documents: { documentNo: string; agtState: string | null }[];
  })[];
  /** A consulta mais recente de cada documento, com o estado actual do documento. */
  latestChecks: (Company & {
    documentNo: string;
    agtState: string | null;
    decision: string;
    origin: string;
    httpStatus: number | null;
    responseBody: unknown;
    createdAt: Date;
  })[];
  /** Dias completos com diferenças. */
  listDifferences: (Company & { taxRegistrationNumber: string; documentDate: string; differences: unknown; createdAt: Date })[];
  /** Dias com tentativas incompletas e nenhuma completa. */
  pendingDays: (Company & { taxRegistrationNumber: string; documentDate: string; attempts: number; lastReason: string | null; lastAt: Date })[];
};

export type AgtReviewError = { code: string; description: string };
export type AgtReviewTone = "danger" | "warning" | "info";

export type AgtReviewView = {
  abandoned: (Company & {
    environmentLabel: string;
    submissionUuid: string;
    taxRegistrationNumber: string;
    requestId: string | null;
    attempts: string;
    createdAt: Date;
    waiting: { documentNo: string; stateLabel: string }[];
  })[];
  unconfirmed: (Company & {
    environmentLabel: string;
    documentNo: string;
    stateLabel: string;
    label: string;
    explanation: string;
    tone: AgtReviewTone;
    origin: string;
    errors: AgtReviewError[];
    checkedAt: Date;
  })[];
  differences: (Company & {
    environmentLabel: string;
    taxRegistrationNumber: string;
    documentDate: string;
    documentNo: string;
    label: string;
    detail: string;
    tone: AgtReviewTone;
    listedAt: Date;
  })[];
  pendingDays: (Company & {
    environmentLabel: string;
    taxRegistrationNumber: string;
    documentDate: string;
    attempts: number;
    lastReason: string;
    lastAt: Date;
  })[];
  total: number;
};

/** Estados de quem ainda espera por um resultado da AGT. */
export const REVIEW_WAITING_STATES: readonly AgtDocumentState[] = ["issued_pending_submission", "submitted", "pending_validation"];
/** Decisões da consulta que pedem revisão (agt_document_check_decision_check). */
export const REVIEW_CHECK_DECISIONS = ["unknown", "unexpected", "config_error"] as const;

const ENVIRONMENT_LABELS: Record<AgtEnvironmentName, string> = { homologation: "Homologação (testes)", production: "Produção" };

export function environmentLabel(environment: string): string {
  return (ENVIRONMENT_LABELS as Record<string, string>)[environment] ?? environment;
}

function stateLabel(state: string | null): string {
  return state ? ((AGT_STATE_LABELS as Record<string, string>)[state] ?? state) : "Sem estado";
}

const isWaiting = (state: string | null) => state !== null && (REVIEW_WAITING_STATES as readonly string[]).includes(state);

const CHECK_TEXT: Record<(typeof REVIEW_CHECK_DECISIONS)[number], { label: string; explanation: string; tone: AgtReviewTone }> = {
  unknown: {
    label: "A AGT não conhece o documento",
    explanation: "A consulta devolveu E93. Confirmar se o envio chegou à AGT antes de o repetir; o número não se reutiliza.",
    tone: "danger",
  },
  unexpected: {
    label: "Resposta por rever",
    explanation: "A AGT respondeu, mas sem o estado de validação ou com outro documento. Ver a resposta guardada na consulta.",
    tone: "warning",
  },
  config_error: {
    label: "A AGT recusou a consulta",
    explanation: "Normalmente é configuração: credenciais, NIF, chave ou assinatura. Os erros oficiais estão ao lado.",
    tone: "warning",
  },
};

function parseDifferences(stored: unknown): ListDifference[] {
  if (!Array.isArray(stored)) return [];
  const out: ListDifference[] = [];
  for (const item of stored) {
    if (typeof item !== "object" || item === null) continue;
    const d = item as Record<string, unknown>;
    if (typeof d.documentNo !== "string" || !(LIST_DIFFERENCE_KINDS as readonly string[]).includes(String(d.kind))) continue;
    out.push(d as ListDifference);
  }
  return out;
}

function describeDifference(d: ListDifference): { label: string; detail: string; tone: AgtReviewTone } {
  switch (d.kind) {
    case "only_at_agt":
      return {
        label: "Número só na AGT",
        detail: "A AGT tem este número e nós não. Pode haver outro programa ou outra pessoa a usar a mesma série.",
        tone: "danger",
      };
    case "date_mismatch":
      return {
        label: "Data diferente",
        detail: `Para nós o documento é de ${d.ourDate}; na AGT, de ${d.agtDate ?? "data não indicada"}.`,
        tone: "warning",
      };
    case "validated_missing":
      return { label: "Validado mas fora da lista", detail: "Validámos este documento e a AGT não o lista nesse dia.", tone: "warning" };
    case "listed_not_registered":
      return {
        label: "Listado apesar de não registado",
        detail: `Para nós está «${stateLabel(d.agtState)}», mas a AGT lista-o como emitido.`,
        tone: "warning",
      };
  }
}

export function buildAgtReview(rows: AgtReviewRows): AgtReviewView {
  const abandoned = rows.abandoned
    .map((s) => ({
      tenantId: s.tenantId,
      companyName: s.companyName,
      environment: s.environment,
      environmentLabel: environmentLabel(s.environment),
      submissionUuid: s.submissionUuid,
      taxRegistrationNumber: s.taxRegistrationNumber,
      requestId: s.requestId,
      attempts: `${s.sendAttempts} envio(s), ${s.pollAttempts} consulta(s) de estado`,
      createdAt: s.createdAt,
      waiting: s.documents.filter((d) => isWaiting(d.agtState)).map((d) => ({ documentNo: d.documentNo, stateLabel: stateLabel(d.agtState) })),
    }))
    .filter((s) => s.waiting.length > 0);

  const unconfirmed = rows.latestChecks.flatMap((c) => {
    const text = (CHECK_TEXT as Record<string, (typeof CHECK_TEXT)[keyof typeof CHECK_TEXT]>)[c.decision];
    if (!text || !isWaiting(c.agtState)) return [];
    return [
      {
        tenantId: c.tenantId,
        companyName: c.companyName,
        environment: c.environment,
        environmentLabel: environmentLabel(c.environment),
        documentNo: c.documentNo,
        stateLabel: stateLabel(c.agtState),
        ...text,
        origin: c.origin === "manual" ? "Botão «Consultar na AGT»" : "Reconciliação diária",
        errors: extractErrors(c.responseBody, c.httpStatus ?? undefined).map((e) => ({ code: e.code, description: e.description })),
        checkedAt: c.createdAt,
      },
    ];
  });

  const differences = rows.listDifferences.flatMap((day) =>
    parseDifferences(day.differences).map((d) => ({
      tenantId: day.tenantId,
      companyName: day.companyName,
      environment: day.environment,
      environmentLabel: environmentLabel(day.environment),
      taxRegistrationNumber: day.taxRegistrationNumber,
      documentDate: day.documentDate,
      documentNo: d.documentNo,
      ...describeDifference(d),
      listedAt: day.createdAt,
    })),
  );
  // As mais graves primeiro; dentro de cada gravidade, os dias mais recentes.
  differences.sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger") || b.documentDate.localeCompare(a.documentDate));

  const pendingDays = rows.pendingDays.map((p) => ({
    tenantId: p.tenantId,
    companyName: p.companyName,
    environment: p.environment,
    environmentLabel: environmentLabel(p.environment),
    taxRegistrationNumber: p.taxRegistrationNumber,
    documentDate: p.documentDate,
    attempts: p.attempts,
    lastReason: p.lastReason?.trim() || "Sem motivo guardado",
    lastAt: p.lastAt,
  }));

  return { abandoned, unconfirmed, differences, pendingDays, total: abandoned.length + unconfirmed.length + differences.length + pendingDays.length };
}
