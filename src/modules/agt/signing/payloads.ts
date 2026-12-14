/**
 * Objectos assinados por cada assinatura JWS, na ordem dos exemplos oficiais.
 * Fonte: AGT-FE-v1 e v2 (lida a 05/11/2026), "Estrutura das Assinaturas Digitais" e páginas de cada serviço.
 * `confirmed: false` = payload ambíguo na documentação (P-AGT-03).
 */
import type { AgtService } from "../config/types.ts";

export type SoftwareInfoDetail = {
  productId: string;
  productVersion: string;
  softwareValidationNumber: string;
};

/** [DOC] jwsSoftwareSignature — o objecto completo softwareInfoDetail. */
export function softwareSignaturePayload(d: SoftwareInfoDetail) {
  return {
    productId: d.productId,
    productVersion: d.productVersion,
    softwareValidationNumber: d.softwareValidationNumber,
  };
}

export type DocumentTotals = { taxPayable: number; netTotal: number; grossTotal: number };

export type DocumentSignatureInput = {
  documentNo: string;
  taxRegistrationNumber: string;
  documentType: string;
  documentDate: string;
  customerTaxID: string;
  customerCountry: string;
  companyName: string;
  documentTotals: DocumentTotals;
};

/** [DOC] jwsDocumentSignature. */
export function documentSignaturePayload(d: DocumentSignatureInput) {
  return {
    documentNo: d.documentNo,
    taxRegistrationNumber: d.taxRegistrationNumber,
    documentType: d.documentType,
    documentDate: d.documentDate,
    customerTaxID: d.customerTaxID,
    customerCountry: d.customerCountry,
    companyName: d.companyName,
    documentTotals: {
      taxPayable: d.documentTotals.taxPayable,
      netTotal: d.documentTotals.netTotal,
      grossTotal: d.documentTotals.grossTotal,
    },
  };
}

type RequestSignatureSpec = {
  /** Campos (e ordem) do objecto assinado pela jwsSignature. */
  fields: readonly string[];
  confirmed: boolean;
  note?: string;
};

/** jwsSignature por serviço. */
export const REQUEST_SIGNATURE_SPECS: Record<AgtService, RequestSignatureSpec> = {
  obterEstado: { fields: ["taxRegistrationNumber", "requestID"], confirmed: true },
  consultarFactura: { fields: ["taxRegistrationNumber", "documentNo"], confirmed: true },
  listarFacturas: {
    // O campo da página vem da configuração (`listSignaturePageField`, por omissão requestedPage): ver request-builder.
    fields: ["taxRegistrationNumber", "queryStartDate", "queryEndDate", "requestedPage", "page"],
    confirmed: false,
    note: "I-28: a v2 acrescenta requestedPage aos campos assinados, mas o parâmetro de entrada chama-se page.",
  },
  validarDocumento: {
    fields: ["taxRegistrationNumber", "documentNo", "action", "deductibleVATPercentage", "nonDeductibleAmount"],
    confirmed: false,
    note: "I-24: bloco 'Payload assinatura' com 5 campos; a tabela só menciona NIF e documentNo. A v2 troca os campos de dedução (deductAllVAT, deductibleVATLines) e mantém o bloco antigo.",
  },
  solicitarSerie: {
    fields: ["taxRegistrationNumber", "seriesYear", "documentType", "establishmentNumber", "seriesContingencyIndicator"],
    confirmed: false,
    note: "I-07: a tabela omite seriesContingencyIndicator.",
  },
  // I-08 resolvida na v2: a tabela passa a indicar só taxRegistrationNumber.
  listarSeries: { fields: ["taxRegistrationNumber"], confirmed: true },
  registarFactura: {
    fields: ["taxRegistrationNumber", "submissionUUID"],
    confirmed: false,
    note: "Não indicado na documentação. Hipótese provisória — só para homologação.",
  },
};

/** Constrói o objecto da jwsSignature; campos opcionais ausentes são omitidos. */
export function requestSignaturePayload(
  service: AgtService,
  request: Record<string, unknown>,
): Record<string, unknown> {
  const spec = REQUEST_SIGNATURE_SPECS[service];
  const out: Record<string, unknown> = {};
  for (const f of spec.fields) {
    if (request[f] !== undefined && request[f] !== null) out[f] = request[f];
  }
  if (out.taxRegistrationNumber === undefined) {
    throw new Error(`jwsSignature de ${service} exige taxRegistrationNumber.`);
  }
  return out;
}
