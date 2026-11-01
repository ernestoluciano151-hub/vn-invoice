/**
 * Mapeamento de um documento interno emitido para o objecto `document` de
 * registarFactura. Fonte: AGT-FE-v1, "Registar Factura".
 *
 * Valores monetários chegam como strings decimais (calculadas com decimal.js) e
 * são convertidos em números JSON só aqui, com verificação de exactidão.
 */
import type { AgtDocumentType } from "./document-types.ts";
import { usesPaymentReceipt } from "./document-types.ts";
import type { DocumentTotals } from "../signing/payloads.ts";

/** [DOC] operationType por linha. Não é deduzido automaticamente (AGT-DOC-09). */
export const OPERATION_TYPES = ["SE", "SS", "STP", "SR", "SIF", "SHS", "ST", "SG", "TB", "AS", "QT", "RD"] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

/** [DOC] Comprador doméstico sem identificação. */
export const UNIDENTIFIED_DOMESTIC_CUSTOMER = "999999999";

/** [DOC] Máximo de documentos por pedido. */
export const MAX_DOCUMENTS_PER_REQUEST = 30;

export type IssuedLineTax = {
  taxType: "IVA" | "IS" | "IEC" | "CEOC" | "NS";
  taxCountryRegion: string;
  taxCode?: string;
  taxPercentage: string;
  taxContribution: string;
  taxExemptionCode?: string;
};

export type IssuedLine = {
  lineNumber: number;
  operationType: OperationType;
  /** [DOC] Obrigatório em GF (factura genérica) e FG (factura global). */
  operationDate?: string;
  productCode: string;
  productDescription: string;
  quantity: string;
  unitOfMeasure: string;
  unitPriceBase: string;
  unitPrice: string;
  /** Montante da linha sem impostos, já descontado. */
  netAmount: string;
  settlementAmount: string;
  taxes: IssuedLineTax[];
  reference?: { reference: string; reason?: string };
};

export type IssuedDocumentForAgt = {
  documentNo: string;
  documentStatus: "N" | "C";
  rejectedDocumentNo?: string;
  documentDate: string; // AAAA-MM-DD
  documentType: AgtDocumentType;
  eacCode?: string;
  systemEntryDate: string; // ISO 8601
  customerTaxID: string | null;
  customerCountry: string; // ISO 3166-1 alfa-2
  /** [AMB] P-AGT-06: semântica por confirmar. */
  companyName: string;
  lines: IssuedLine[];
  totals: { taxPayable: string; netTotal: string; grossTotal: string };
};

export class AgtMappingError extends Error {
  override name = "AgtMappingError";
}

/**
 * Converte "1234.50" num número JSON, garantindo que a serialização não perde precisão.
 * Rejeita negativos: os campos monetários e quantidades do registo têm "minimum": 0 [DOC].
 */
export function toJsonNumber(decimal: string, maxDecimals?: number): number {
  if (!/^\d+(\.\d+)?$/.test(decimal)) throw new AgtMappingError(`Valor decimal inválido ou negativo: ${decimal}`);
  const [, frac = ""] = decimal.split(".");
  if (maxDecimals !== undefined && frac.replace(/0+$/, "").length > maxDecimals) {
    throw new AgtMappingError(`Valor com mais de ${maxDecimals} casas decimais: ${decimal}`);
  }
  const n = Number(decimal);
  const normalized = decimal.replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  if (String(n) !== normalized) throw new AgtMappingError(`Valor não representável sem perda: ${decimal}`);
  return n;
}

export function resolveCustomerTaxId(taxId: string | null, country: string): string {
  const t = taxId?.trim();
  if (t) return t;
  if (country === "AO") return UNIDENTIFIED_DOMESTIC_CUSTOMER;
  throw new AgtMappingError("Cliente estrangeiro sem número de identificação fiscal.");
}

export function documentTotalsForAgt(totals: IssuedDocumentForAgt["totals"]): DocumentTotals {
  return {
    taxPayable: toJsonNumber(totals.taxPayable, 2),
    netTotal: toJsonNumber(totals.netTotal, 2),
    grossTotal: toJsonNumber(totals.grossTotal, 2),
  };
}

/** Objecto `document` sem a assinatura (acrescentada pelo assinador). */
export function mapDocument(doc: IssuedDocumentForAgt) {
  if (doc.documentStatus === "C" && !doc.rejectedDocumentNo) {
    throw new AgtMappingError("Documento de correcção exige rejectedDocumentNo.");
  }
  if (usesPaymentReceipt(doc.documentType)) {
    throw new AgtMappingError(`Tipo ${doc.documentType} usa paymentReceipt — ainda não suportado.`);
  }
  if (doc.lines.length === 0) throw new AgtMappingError("O documento não tem linhas.");
  doc.lines.forEach((l, i) => {
    if (l.lineNumber !== i + 1) throw new AgtMappingError("lineNumber tem de começar em 1 e incrementar de 1 (E12).");
    if (!OPERATION_TYPES.includes(l.operationType)) throw new AgtMappingError(`operationType inválido na linha ${i + 1}.`);
    if ((doc.documentType === "GF" || doc.documentType === "FG") && !l.operationDate) {
      throw new AgtMappingError(`Linha ${i + 1}: operationDate é obrigatório em ${doc.documentType}.`);
    }
    if (doc.documentType === "NC" && !l.reference) {
      throw new AgtMappingError("Nota de crédito exige referenceInfo em cada linha (E13).");
    }
    for (const t of l.taxes) {
      if ((t.taxCode === "ISE" || t.taxType === "NS") && !t.taxExemptionCode) {
        throw new AgtMappingError(`Linha ${i + 1}: isenção/não sujeição exige taxExemptionCode.`);
      }
    }
  });

  // [DOC] E16/E17: NC com valores a débito; restantes documentos a crédito. Só um dos dois é enviado.
  const lineAmount = (netAmount: string): { debitAmount?: number; creditAmount?: number } =>
    doc.documentType === "NC"
      ? { debitAmount: toJsonNumber(netAmount, 2) }
      : { creditAmount: toJsonNumber(netAmount, 2) };

  return {
    documentNo: doc.documentNo,
    documentStatus: doc.documentStatus,
    ...(doc.documentStatus === "C" ? { rejectedDocumentNo: doc.rejectedDocumentNo } : {}),
    documentDate: doc.documentDate,
    documentType: doc.documentType,
    ...(doc.eacCode ? { eacCode: doc.eacCode } : {}),
    systemEntryDate: doc.systemEntryDate,
    customerTaxID: resolveCustomerTaxId(doc.customerTaxID, doc.customerCountry),
    customerCountry: doc.customerCountry,
    companyName: doc.companyName,
    lines: doc.lines.map((l) => ({
      lineNumber: l.lineNumber,
      operationType: l.operationType,
      ...(l.operationDate ? { operationDate: l.operationDate } : {}),
      productCode: l.productCode,
      productDescription: l.productDescription,
      quantity: toJsonNumber(l.quantity),
      unitOfMeasure: l.unitOfMeasure,
      unitPriceBase: toJsonNumber(l.unitPriceBase),
      unitPrice: toJsonNumber(l.unitPrice),
      ...(l.reference ? { referenceInfo: l.reference } : {}),
      ...lineAmount(l.netAmount),
      taxes: l.taxes.map((t) => ({
        taxType: t.taxType,
        taxCountryRegion: t.taxCountryRegion,
        ...(t.taxCode ? { taxCode: t.taxCode } : {}),
        taxPercentage: toJsonNumber(t.taxPercentage),
        taxContribution: toJsonNumber(t.taxContribution, 2),
        ...(t.taxExemptionCode ? { taxExemptionCode: t.taxExemptionCode } : {}),
      })),
      settlementAmount: toJsonNumber(l.settlementAmount, 2),
    })),
    // [DOC] currency omitido em transacções nacionais em Kwanzas (multi-moeda fora de âmbito).
    documentTotals: documentTotalsForAgt(doc.totals),
  };
}

export function assertBatchSize(count: number): void {
  if (count < 1) throw new AgtMappingError("O pedido não tem documentos.");
  if (count > MAX_DOCUMENTS_PER_REQUEST) {
    throw new AgtMappingError(`Máximo de ${MAX_DOCUMENTS_PER_REQUEST} documentos por pedido.`);
  }
}
