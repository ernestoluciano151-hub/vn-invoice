/**
 * Atribuição do número seguinte numa série electrónica da AGT (Fase 9, preparado e desligado). Puro.
 *
 * [DOC] A série e o intervalo (firstDocumentNo..lastDocumentNo) são atribuídos pela AGT (solicitarSerie).
 * [DOC v2] O número sequencial do documentNo não tem zeros à esquerda (docs/agt/v2-diferencas.md):
 * `buildDocumentNo` usa o número sem enchimento.
 * [ARQ] A leitura do último número e a escrita do documento correm na mesma transacção, depois de um
 * bloqueio por empresa e série (series-repository.ts); a base confirma tudo outra vez (trigger
 * `document_guard` e UNIQUE (tenant_id, agt_series_id, agt_number)).
 */
import type { AgtEnvironment } from "../config/environments.ts";
import { buildDocumentNo } from "../mapping/document-number.ts";
import { toAgtDocumentType, type AgtDocumentType, type InternalDocumentType } from "../mapping/document-types.ts";
import { assertNumberUsable, SeriesUsageError, type AgtSeriesStatus, type AuthorizedSeries } from "./series-policy.ts";

/** Ambientes onde uma série pode ter sido atribuída. `mock` e `disabled` nunca têm séries. */
export type AgtSeriesEnvironment = Extract<AgtEnvironment, "homologation" | "production">;

export type AllocatableSeries = AuthorizedSeries & {
  id: string;
  environment: AgtSeriesEnvironment;
  /** A/U/F de listarSeries; nulo até à primeira reconciliação. */
  agtStatus: AgtSeriesStatus | null;
};

export type AllocationContext = {
  tenantId: string;
  taxRegistrationNumber: string;
  /** Tipo interno do documento (o mesmo texto do módulo de documentos). */
  internalType: InternalDocumentType;
  /** Data do documento, AAAA-MM-DD. */
  documentDate: string;
  /** Ambiente AGT configurado agora. */
  environment: AgtEnvironment;
};

export type Allocation = {
  seriesId: string;
  documentType: AgtDocumentType;
  number: bigint;
  /** Ex.: «FT FT6325S2C/7». */
  documentNo: string;
  /** Números que ainda restam depois deste (para avisar antes de a série se esgotar). */
  remaining: bigint;
};

export class SeriesExhaustedError extends SeriesUsageError {
  override name = "SeriesExhaustedError";
}

/**
 * Próximo número livre na série, ou recusa explícita. `lastAllocated` é o maior número já gravado num
 * documento desta série (nulo se ainda não houver nenhum).
 */
export function nextAgtNumber(series: AllocatableSeries, lastAllocated: bigint | null, ctx: AllocationContext): Allocation {
  const documentType = toAgtDocumentType(ctx.internalType);
  if (!documentType) {
    throw new SeriesUsageError("Este tipo de documento não é comunicado à AGT e mantém a numeração local (ex.: pró-forma).");
  }
  if (ctx.environment !== series.environment) {
    throw new SeriesUsageError(`A série ${series.seriesCode} foi atribuída no ambiente ${series.environment} e não serve no ambiente ${ctx.environment}.`);
  }
  if (series.agtStatus === "F") {
    // [ARQ] Conservador: uma série fechada em listarSeries não recebe mais documentos.
    throw new SeriesUsageError(`A série ${series.seriesCode} está fechada na AGT.`);
  }
  // Titularidade, tipo (E37) e ano (E38), verificados antes do intervalo para a recusa dizer o motivo certo.
  const usage = { tenantId: ctx.tenantId, taxRegistrationNumber: ctx.taxRegistrationNumber, documentType, documentDate: ctx.documentDate };
  assertNumberUsable(series, usage, series.firstDocumentNo);

  const number = lastAllocated === null ? series.firstDocumentNo : lastAllocated + 1n;
  if (number > series.lastDocumentNo) {
    throw new SeriesExhaustedError(
      `A série ${series.seriesCode} esgotou o intervalo autorizado (${series.firstDocumentNo} a ${series.lastDocumentNo}). ` +
        "É preciso pedir uma série nova à AGT; o alargamento (estenderSerie) aguarda especificação da AGT (P-AGT-18).",
    );
  }
  assertNumberUsable(series, usage, number);
  return {
    seriesId: series.id,
    documentType,
    number,
    documentNo: buildDocumentNo(documentType, series.seriesCode, number),
    remaining: series.lastDocumentNo - number,
  };
}

/** Colunas do documento que guardam a atribuição. O estado inicial é sempre o de «a aguardar submissão». */
export function agtDocumentColumns(allocation: Allocation) {
  return {
    agtSeriesId: allocation.seriesId,
    agtNumber: allocation.number,
    agtDocumentNo: allocation.documentNo,
    agtState: "issued_pending_submission" as const,
  };
}
