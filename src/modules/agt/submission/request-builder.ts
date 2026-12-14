/**
 * Montagem e assinatura dos pedidos AGT. Corre exclusivamente no servidor.
 */
import { randomUUID } from "node:crypto";
import type { AgtConfig, AgtService } from "../config/environments.ts";
import { signJws, type SigningKey } from "../signing/jws.ts";
import { documentSignaturePayload, requestSignaturePayload, softwareSignaturePayload } from "../signing/payloads.ts";
import {
  assertBatchSize,
  documentTotalsForAgt,
  mapDocument,
  resolveCustomerTaxId,
  type IssuedDocumentForAgt,
} from "../mapping/register-invoice.ts";

export type SigningContext = {
  config: AgtConfig;
  softwareKey: SigningKey;
  taxpayerKey: SigningKey;
  taxRegistrationNumber: string;
  now?: () => Date;
  uuid?: () => string;
};

/** [DOC] softwareInfo = { softwareInfoDetail, jwsSoftwareSignature }. */
export function buildSoftwareInfo(ctx: SigningContext) {
  const s = ctx.config.software;
  const detail = softwareSignaturePayload(s);
  const jwsSoftwareSignature = signJws(detail, ctx.softwareKey, { typ: ctx.config.jwsTyp });
  return {
    softwareInfoDetail: {
      ...detail,
      // P-AGT-04: posição confirmada como obrigatória; fora da assinatura até esclarecimento.
      ...(s.signatureVersion !== null ? { signatureVersion: s.signatureVersion } : {}),
    },
    jwsSoftwareSignature,
  };
}

function envelope(ctx: SigningContext) {
  return {
    schemaVersion: ctx.config.schemaVersion,
    submissionUUID: (ctx.uuid ?? randomUUID)(),
    taxRegistrationNumber: ctx.taxRegistrationNumber,
    submissionTimeStamp: (ctx.now ?? (() => new Date()))().toISOString(),
  };
}

function signRequest(service: AgtService, body: Record<string, unknown>, ctx: SigningContext) {
  const payload = requestSignaturePayload(service, body);
  return signJws(payload, ctx.taxpayerKey, { typ: ctx.config.jwsTyp });
}

export function buildRegisterInvoiceRequest(docs: IssuedDocumentForAgt[], ctx: SigningContext) {
  assertBatchSize(docs.length);
  const documents = docs.map((doc) => {
    const mapped = mapDocument(doc);
    const jwsDocumentSignature = signJws(
      documentSignaturePayload({
        documentNo: doc.documentNo,
        taxRegistrationNumber: ctx.taxRegistrationNumber,
        documentType: doc.documentType,
        documentDate: doc.documentDate,
        customerTaxID: resolveCustomerTaxId(doc.customerTaxID, doc.customerCountry),
        customerCountry: doc.customerCountry,
        companyName: doc.companyName,
        documentTotals: documentTotalsForAgt(doc.totals),
      }),
      ctx.taxpayerKey,
      { typ: ctx.config.jwsTyp },
    );
    // Ordem dos campos como no exemplo oficial (assinatura logo após documentStatus).
    const { documentNo, documentStatus, ...rest } = mapped;
    return { documentNo, documentStatus, jwsDocumentSignature, ...rest };
  });

  const base = { ...envelope(ctx), softwareInfo: buildSoftwareInfo(ctx), numberOfEntries: documents.length, documents };
  return { ...base, jwsSignature: signRequest("registarFactura", base, ctx) };
}

export function buildStatusRequest(requestID: string, ctx: SigningContext) {
  const base = { ...envelope(ctx), softwareInfo: buildSoftwareInfo(ctx), requestID };
  return { ...base, jwsSignature: signRequest("obterEstado", base, ctx) };
}

export function buildConsultDocumentRequest(documentNo: string, ctx: SigningContext) {
  const base = { ...envelope(ctx), softwareInfo: buildSoftwareInfo(ctx), documentNo };
  return { ...base, jwsSignature: signRequest("consultarFactura", base, ctx) };
}

/**
 * `listarFacturas` das facturas EMITIDAS. A página entra na assinatura com o nome configurado (I-28): por omissão
 * `requestedPage`, com o número da página; `page` assina o campo tal como vai no pedido; `none` não a assina.
 */
export function buildListDocumentsRequest(
  q: { queryStartDate: string; queryEndDate: string; page?: number; size?: number },
  ctx: SigningContext,
) {
  const base = {
    ...envelope(ctx),
    softwareInfo: buildSoftwareInfo(ctx),
    queryStartDate: q.queryStartDate,
    queryEndDate: q.queryEndDate,
    tipoListagem: "EMITIDAS",
    ...(q.page !== undefined ? { page: q.page } : {}),
    ...(q.size !== undefined ? { size: q.size } : {}),
  };
  const field = ctx.config.listSignaturePageField;
  const signed: Record<string, unknown> = { taxRegistrationNumber: base.taxRegistrationNumber, queryStartDate: base.queryStartDate, queryEndDate: base.queryEndDate };
  if (field !== "none" && q.page !== undefined) signed[field] = q.page;
  return { ...base, jwsSignature: signRequest("listarFacturas", signed, ctx) };
}

export function buildRequestSeriesRequest(
  s: { seriesYear: number; documentType: string; establishmentNumber: string; contingency: boolean },
  ctx: SigningContext,
) {
  const base = {
    ...envelope(ctx),
    softwareInfo: buildSoftwareInfo(ctx),
    seriesYear: s.seriesYear,
    documentType: s.documentType,
    establishmentNumber: s.establishmentNumber,
    seriesContingencyIndicator: s.contingency ? "C" : "N",
  };
  return { ...base, jwsSignature: signRequest("solicitarSerie", base, ctx) };
}
