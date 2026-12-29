/**
 * Exportação dos documentos em JSON (puro, sem I/O; docs/agt/plano-exportacao-json.md, aprovado a 29/12/2026).
 *
 * Formato INTERNO do VN INVOICE, com versão própria: a AGT pede a exportação em formato estruturado (Termos da
 * certificação, art. 3.º), mas não publicou nenhum esquema. Nunca se apresenta como formato oficial.
 *
 * - Só lê o que ficou congelado na emissão; nada é recalculado. Os valores saem no texto decimal guardado e sem
 *   sinal: a nota de crédito tem valores positivos, como no documento, e distingue-se pelo tipo.
 * - Cada campo é escolhido à mão. O que não está aqui não sai: logótipo, contas bancárias, contactos do cliente,
 *   nomes de utilizadores, identificadores internos, corpos assinados e assinaturas da AGT.
 * - Rascunhos nunca saem.
 */
import { toAgtDocumentType } from "../../agt/mapping/document-types.ts";
import type { FiscalInfoView } from "../../agt/submission/fiscal-info.ts";
import { getDocumentType, type DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import { NO_TAX } from "../../invoicing/config/tax-rates.ts";
import type { DraftLine } from "../../invoicing/domain/draft.ts";
import type { StoredDocument } from "../stored.ts";
import type { Range } from "./insights.ts";
import { receiptTotal } from "./receipts.ts";

export const EXPORT_FORMAT = "vn-invoice-documents";
/** Muda quando um campo sai, muda de nome ou de significado. */
export const EXPORT_FORMAT_VERSION = "1.0";
/** Nome e versão registados no Portal do Parceiro da AGT. */
export const EXPORT_SOFTWARE = { productId: "VN INVOICE", productVersion: "1.0" } as const;

/** Documento guardado e o que a base sabe dele fora do próprio registo. */
export type ExportSource = {
  document: StoredDocument;
  /** «Informação fiscal» do documento; nula quando não tem número da AGT. */
  agt: Pick<FiscalInfoView, "agtDocumentNo" | "environment" | "state" | "penalty" | "submissions"> | null;
  /** SHA-256 do PDF arquivado na emissão; nulo quando ainda não há arquivo. */
  pdfSha256: string | null;
};

type Party = {
  name: string;
  taxId: string | null;
  address: string | null;
  municipality: string | null;
  province: string | null;
  country: string | null;
};

export type ExportedLine = {
  lineNumber: number;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  operationType: string | null;
  operationDate: string | null;
  /** Regra do catálogo fiscal; nula sem imposto configurado. */
  taxRuleId: string | null;
  taxPercentage: string | null;
  exemptionCode: string | null;
  gross: string | null;
  discount: string | null;
  net: string | null;
  tax: string | null;
  total: string | null;
};

export type ExportedReference = {
  relation: "adjusts" | "corrects" | "converted_from" | "uses_advance";
  type: DocumentTypeCode;
  number: string | null;
  mention: string | null;
  reason: string | null;
};

export type ExportedDocument = {
  number: string;
  type: DocumentTypeCode;
  typeLabel: string;
  agtType: string | null;
  fiscal: boolean;
  status: "issued" | "cancelled";
  issueDate: string;
  dueDate: string | null;
  issuedAt: string | null;
  currency: string;
  billingPeriod: { from: string; to: string } | null;
  issuer: Party | null;
  customer: Party | null;
  notes: string | null;
  lines: ExportedLine[];
  taxes: { taxRuleId: string | null; label: string; taxPercentage: string; base: string; tax: string }[];
  /** Nulos no recibo, que não tem base nem imposto próprios; o valor dele está em `payment`. */
  totals: { gross: string; discount: string; net: string; tax: string; total: string } | null;
  payment: { mechanism: string; amount: string; allocations: { number: string; amount: string }[] } | null;
  references: ExportedReference[];
  cancellation: { at: string; reason: string } | null;
  pdfSha256: string | null;
  agt: {
    documentNo: string;
    environment: "homologation" | "production" | null;
    state: string;
    validatedWithPenalty: boolean;
    submissions: { createdAt: string; requestId: string | null; result: "V" | "I" | null; errors: { code: string; description: string }[] }[];
  } | null;
};

export type DocumentsExport = {
  format: typeof EXPORT_FORMAT;
  formatVersion: typeof EXPORT_FORMAT_VERSION;
  exportedAt: string;
  software: typeof EXPORT_SOFTWARE;
  company: { name: string; taxId: string };
  /** Nulo na exportação de um só documento. */
  period: Range | null;
  documentCount: number;
  documents: ExportedDocument[];
};

const text = (value: string | null | undefined): string | null => value?.trim() || null;
const ruleId = (taxRateId: string): string | null => (taxRateId === NO_TAX.id ? null : taxRateId);

type PartyFields = { name: string; taxId: string; address: string; municipality: string; province: string; country: string };

function party(p: PartyFields | null | undefined): Party | null {
  if (!p) return null;
  return {
    name: p.name,
    taxId: text(p.taxId),
    address: text(p.address),
    municipality: text(p.municipality),
    province: text(p.province),
    country: text(p.country),
  };
}

function exportLine(line: DraftLine, index: number, doc: StoredDocument): ExportedLine {
  const amounts = doc.totals?.lines[index];
  return {
    lineNumber: index + 1,
    code: text(line.code),
    description: line.description,
    unit: text(line.unit),
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountPercent: line.discountPercent,
    operationType: line.operationType ?? null,
    operationDate: line.operationDate ?? null,
    taxRuleId: ruleId(line.taxRateId),
    // A percentagem congelada no documento, não a do catálogo de hoje.
    taxPercentage: doc.totals?.taxes.find((t) => t.taxRateId === line.taxRateId)?.ratePercent ?? null,
    exemptionCode: line.exemptionCode ?? null,
    gross: amounts?.gross ?? null,
    discount: amounts?.discount ?? null,
    net: amounts?.base ?? null,
    tax: amounts?.tax ?? null,
    total: amounts?.total ?? null,
  };
}

/** Só as ligações para trás (de onde o documento vem). As inversas lêem-se no outro documento. */
function references(doc: StoredDocument): ExportedReference[] {
  const out: ExportedReference[] = [];
  const { origin, correction } = doc.draft;
  if (origin) out.push({ relation: "adjusts", type: origin.type, number: origin.number, mention: origin.mention, reason: text(origin.reason) });
  if (correction) out.push({ relation: "corrects", type: doc.type, number: correction.number, mention: null, reason: null });
  for (const link of doc.links) {
    if (link.relation !== "converted_from" && link.relation !== "uses_advance") continue;
    out.push({ relation: link.relation, type: link.type, number: link.number, mention: null, reason: null });
  }
  return out;
}

/** Um documento numerado. Nulo num rascunho: não tem número nem valores definitivos. */
export function exportDocument({ document: doc, agt, pdfSha256 }: ExportSource): ExportedDocument | null {
  if (doc.status === "draft" || !doc.number) return null;
  const config = getDocumentType(doc.type);
  const isReceipt = doc.type === "receipt";
  const totals = isReceipt ? null : doc.totals;
  return {
    number: doc.number,
    type: doc.type,
    typeLabel: config.label,
    agtType: toAgtDocumentType(doc.type),
    fiscal: !config.nonFiscal,
    status: doc.status,
    issueDate: doc.draft.issueDate,
    dueDate: text(doc.draft.dueDate),
    issuedAt: doc.issuedAt ?? null,
    currency: doc.draft.currency,
    billingPeriod: doc.draft.period ? { from: doc.draft.period.start, to: doc.draft.period.end } : null,
    issuer: party(doc.company),
    customer: party(doc.draft.customer),
    notes: text(doc.draft.notes),
    lines: doc.draft.lines.map((line, i) => exportLine(line, i, doc)),
    taxes: (totals?.taxes ?? []).map((t) => ({
      taxRuleId: ruleId(t.taxRateId),
      label: t.label,
      taxPercentage: t.ratePercent,
      base: t.base,
      tax: t.tax,
    })),
    totals: totals
      ? { gross: totals.subtotal, discount: totals.discountTotal, net: totals.netTotal, tax: totals.taxTotal, total: totals.total }
      : null,
    payment: doc.payment
      ? {
          mechanism: doc.payment.mechanism,
          amount: receiptTotal(doc.payment),
          allocations: doc.payment.allocations.map((a) => ({ number: a.number, amount: a.amount })),
        }
      : null,
    references: references(doc),
    cancellation: doc.cancellation ? { at: doc.cancellation.at, reason: doc.cancellation.reason } : null,
    pdfSha256,
    agt: agt
      ? {
          documentNo: agt.agtDocumentNo,
          environment: agt.environment,
          state: agt.state,
          validatedWithPenalty: agt.penalty,
          submissions: agt.submissions.map((s) => ({
            createdAt: s.at,
            requestId: s.requestId,
            result: s.result,
            errors: s.errors.map((e) => ({ code: e.code, description: e.description })),
          })),
        }
      : null,
  };
}

/** O ficheiro completo, com os documentos por data e número. `period` nulo: um só documento, sem filtro de datas. */
export function buildDocumentsExport(
  documents: readonly ExportedDocument[],
  ctx: { company: { name: string; taxId: string }; period: Range | null; exportedAt: string },
): DocumentsExport {
  const { period } = ctx;
  const selected = documents
    .filter((d) => !period || (d.issueDate >= period.from && d.issueDate <= period.to))
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number, "pt", { numeric: true }));
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: ctx.exportedAt,
    software: EXPORT_SOFTWARE,
    company: { name: ctx.company.name, taxId: ctx.company.taxId },
    period,
    documentCount: selected.length,
    documents: selected,
  };
}

export function serializeExport(file: DocumentsExport): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}
