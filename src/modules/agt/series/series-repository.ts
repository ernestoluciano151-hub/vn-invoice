/**
 * Séries da AGT no Postgres (infraestrutura; Fase 9, preparado e desligado). Recebe sempre o cliente preso
 * à empresa activa (`scopedToTenant`), dentro de uma transacção. A base confirma tudo outra vez: a série
 * confere com o pedido e a resposta guardados (trigger `agt_series_guard`), o número com a série
 * (trigger `document_guard`) e a unicidade com UNIQUE (tenant_id, agt_series_id, agt_number).
 */
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { nextAgtNumber, type AgtSeriesEnvironment, type AllocatableSeries, type Allocation, type AllocationContext } from "./allocator.ts";
import { SeriesUsageError, type AgtSeriesStatus } from "./series-policy.ts";
import type { SeriesFEResult } from "./series-result.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;
export type TenantTx = Parameters<Parameters<TenantClient["$transaction"]>[0]>[0];

export type SeriesRequestRecord = {
  service: "solicitarSerie" | "listarSeries";
  environment: AgtSeriesEnvironment;
  submissionUuid: string | null;
  requestedBy: string;
  /** Corpo tal como foi enviado (sem credenciais). */
  requestBody: Record<string, unknown>;
  outcome: "ok" | "agt_error" | "network_error" | "timeout";
  httpStatus: number | null;
  responseBody: unknown;
};

/** Guarda o pedido e a resposta, tal como foram. Só de acrescentar. */
export async function recordSeriesRequest(tx: TenantTx, tenantId: string, record: SeriesRequestRecord) {
  return tx.agtSeriesRequest.create({
    data: {
      tenantId,
      service: record.service,
      environment: record.environment,
      submissionUuid: record.submissionUuid,
      requestedBy: record.requestedBy,
      requestBody: record.requestBody as Prisma.InputJsonValue,
      outcome: record.outcome,
      httpStatus: record.httpStatus,
      responseBody: record.responseBody === null || record.responseBody === undefined ? undefined : (record.responseBody as Prisma.InputJsonValue),
    },
  });
}

export type AuthorisedSeriesInput = {
  requestId: string;
  environment: AgtSeriesEnvironment;
  taxRegistrationNumber: string;
  seriesYear: number;
  documentType: string;
  establishmentNumber: string;
  contingency: boolean;
  result: SeriesFEResult;
};

/** Grava a série devolvida pela AGT. A base recusa-a se não coincidir com o pedido e a resposta guardados. */
export async function storeAuthorisedSeries(tx: TenantTx, tenantId: string, input: AuthorisedSeriesInput) {
  return tx.agtSeries.create({
    data: {
      tenantId,
      requestId: input.requestId,
      environment: input.environment,
      taxRegistrationNumber: input.taxRegistrationNumber,
      seriesCode: input.result.seriesCode,
      documentType: input.documentType,
      seriesYear: input.seriesYear,
      establishmentNumber: input.establishmentNumber,
      contingency: input.contingency,
      authorizedQuantity: input.result.authorizedQuantity,
      firstDocumentNo: input.result.firstDocumentNo,
      lastDocumentNo: input.result.lastDocumentNo,
    },
  });
}

type SeriesRow = Awaited<ReturnType<TenantTx["agtSeries"]["findFirstOrThrow"]>>;

function toAllocatable(row: SeriesRow): AllocatableSeries {
  return {
    id: row.id,
    tenantId: row.tenantId,
    environment: row.environment as AgtSeriesEnvironment,
    taxRegistrationNumber: row.taxRegistrationNumber,
    seriesCode: row.seriesCode,
    documentType: row.documentType,
    seriesYear: row.seriesYear,
    establishmentNumber: row.establishmentNumber,
    contingency: row.contingency,
    firstDocumentNo: row.firstDocumentNo,
    lastDocumentNo: row.lastDocumentNo,
    agtStatus: row.agtStatus as AgtSeriesStatus | null,
  };
}

/** Séries guardadas da empresa activa (leitura local; não fala com a AGT). */
export async function listStoredSeries(tx: TenantTx) {
  return tx.agtSeries.findMany({ orderBy: [{ seriesYear: "desc" }, { documentType: "asc" }, { seriesCode: "asc" }] });
}

/**
 * Número seguinte numa série, sob bloqueio por empresa e série (o mesmo método da numeração local em
 * src/modules/documents/repository.ts). O bloqueio dura até ao fim da transacção: o documento tem de ser
 * gravado na mesma transacção, com `agtDocumentColumns(allocation)`.
 */
export async function allocateAgtNumber(
  tx: TenantTx,
  seriesId: string,
  ctx: AllocationContext,
): Promise<Allocation> {
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}:agt-series:${seriesId}`}))`;
  const row = await tx.agtSeries.findFirst({ where: { id: seriesId } });
  if (!row) throw new SeriesUsageError("A série não existe nesta empresa.");
  const last = await tx.document.aggregate({ where: { agtSeriesId: seriesId }, _max: { agtNumber: true } });
  return nextAgtNumber(toAllocatable(row), last._max.agtNumber ?? null, ctx);
}
