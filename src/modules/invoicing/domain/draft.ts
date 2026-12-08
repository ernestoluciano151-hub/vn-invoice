import type { Customer } from "@/modules/customers/types";
import type { CatalogItem } from "@/modules/products/types";
import type { DocumentTypeCode } from "../config/document-types.ts";
import {
  PAYMENT_TERMS,
  addDaysIso,
  isValidIsoDate,
  type PaymentMethodId,
  type PaymentTermId,
} from "../config/commercial-terms.ts";
import { NO_TAX } from "../config/tax-rates.ts";
import { RULE_UNCONFIGURED } from "../../fiscal-engine/catalog/catalog-v1.ts";
import type { CurrencyCode } from "./money.ts";
import { suggestedOperationType, type OperationType } from "../../agt/mapping/operation-types.ts";

/** Linha tal como o utilizador a escreve (texto), antes de normalizar. */
export type DraftLine = {
  key: string;
  catalogItemId: string | null;
  code: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRateId: string;
  /** Motivo de isenção (código oficial AGT) quando a taxa o exige. */
  exemptionCode?: string | null;
  /** Nota de crédito: linha do documento de origem que esta linha credita. */
  originLineKey?: string;
  /** Factura global: data da operação (AGT: `operationDate` obrigatório em FG). */
  operationDate?: string;
  /**
   * Tipo de operação da AGT (`operationType`): vem do artigo ou, numa linha livre, da escolha no editor. Fica
   * congelado com o documento na emissão. Rascunhos antigos não o têm.
   */
  operationType?: OperationType;
};

/**
 * Documento de origem de uma nota de crédito ou de débito.
 * DP 71/25: a nota de crédito leva a menção «anulação» ou «rectificação» e
 * identifica o documento; a AGT pede `referenceInfo {reference, reason}` por linha.
 */
export type DocumentOrigin = {
  documentId: string;
  number: string;
  type: DocumentTypeCode;
  issueDate: string;
  /** Só na nota de crédito. */
  mention: "anulação" | "rectificação" | null;
  reason: string;
};

/**
 * Correcção de um documento rejeitado pela AGT (F7, [DOC] E46): o documento novo indica o rejeitado e sai com
 * `documentStatus` "C" e `rejectedDocumentNo`. O número do rejeitado que vai para a AGT lê-se sempre da base;
 * o daqui serve só para mostrar.
 */
export type DocumentCorrection = { documentId: string; number: string };

/** Período que a factura global agrega. */
export type BillingPeriod = { start: string; end: string };

export type InvoiceDraft = {
  documentType: DocumentTypeCode;
  seriesId: string;
  customer: Customer | null;
  issueDate: string; // AAAA-MM-DD
  paymentTermId: PaymentTermId;
  dueDate: string; // AAAA-MM-DD
  paymentMethodId: PaymentMethodId;
  currency: CurrencyCode;
  notes: string;
  lines: DraftLine[];
  /** Nota de crédito e nota de débito. */
  origin?: DocumentOrigin;
  /** Correcção de um documento rejeitado pela AGT (F7). */
  correction?: DocumentCorrection;
  /** Factura global. */
  period?: BillingPeriod;
  /** Factura final: facturas de adiantamento que lhe ficam ligadas. */
  advanceIds?: string[];
};

/** Regra do item no Fiscal Engine → id da taxa da linha (a regra interna "por configurar" é NO_TAX). */
export function lineTaxRateId(ruleId: string | undefined, fallback: string = NO_TAX.id): string {
  if (!ruleId) return fallback;
  return ruleId === RULE_UNCONFIGURED ? NO_TAX.id : ruleId;
}

/** Linha nova: do catálogo (preço, taxa e motivo do item) ou livre (taxa predefinida da empresa). */
export function newLine(key: string, item?: CatalogItem, defaultTaxRateId: string = NO_TAX.id): DraftLine {
  return {
    key,
    catalogItemId: item?.id ?? null,
    code: item?.code ?? "",
    description: item?.name ?? "",
    unit: item?.unit ?? "",
    quantity: "1",
    unitPrice: item ? item.unitPrice.replace(".", ",") : "",
    discountPercent: "0",
    taxRateId: item ? lineTaxRateId(item.taxRuleId) : defaultTaxRateId,
    exemptionCode: item?.exemptionCode ?? null,
    ...(item ? { operationType: item.operationType ?? suggestedOperationType(item.type) } : {}),
  };
}

/** Valores por omissão vindos das configurações da empresa. */
export type DraftDefaults = {
  documentType?: DocumentTypeCode;
  paymentTermId?: PaymentTermId;
  paymentMethodId?: PaymentMethodId;
  notes?: string;
  defaultTaxRateId?: string;
};

export function createInitialDraft(today: string, seriesId: string, firstLineKey: string, defaults: DraftDefaults = {}): InvoiceDraft {
  const paymentTermId = defaults.paymentTermId ?? "net30";
  const draft: InvoiceDraft = {
    documentType: "invoice",
    seriesId,
    customer: null,
    issueDate: today,
    paymentTermId,
    dueDate: dueDateFor(today, paymentTermId, addDaysIso(today, 30)),
    paymentMethodId: defaults.paymentMethodId ?? "bank_transfer",
    currency: "AOA",
    notes: defaults.notes ?? "",
    lines: [newLine(firstLineKey, undefined, defaults.defaultTaxRateId)],
  };
  // Pelo redutor, para o tipo trazer o que precisa (ex.: período da factura global).
  const type = defaults.documentType ?? "invoice";
  return type === "invoice" ? draft : draftReducer(draft, { type: "setDocumentType", documentType: type });
}

export type DraftAction =
  | { type: "set"; patch: Partial<Omit<InvoiceDraft, "lines" | "customer">> }
  | { type: "setDocumentType"; documentType: DocumentTypeCode }
  | { type: "setCustomer"; customer: Customer | null }
  | { type: "setPaymentTerm"; termId: PaymentTermId }
  | { type: "setIssueDate"; issueDate: string }
  | { type: "updateLine"; key: string; patch: Partial<Omit<DraftLine, "key">> }
  | { type: "addLine"; key: string; taxRateId?: string }
  | { type: "removeLine"; key: string }
  | { type: "addCatalogItems"; items: { key: string; item: CatalogItem }[] }
  | { type: "replace"; draft: InvoiceDraft };

function withoutOperationDate(line: DraftLine): DraftLine {
  const copy = { ...line };
  delete copy.operationDate;
  return copy;
}

/** Linhas novas de uma factura global nascem com a data de emissão como data da operação. */
function datedFor(state: InvoiceDraft, line: DraftLine): DraftLine {
  return state.documentType === "global_invoice" ? { ...line, operationDate: state.issueDate } : line;
}

function dueDateFor(issueDate: string, termId: PaymentTermId, current: string): string {
  const term = PAYMENT_TERMS.find((t) => t.id === termId);
  if (!term || term.days === null) return current;
  return addDaysIso(issueDate, term.days);
}

export function draftReducer(state: InvoiceDraft, action: DraftAction): InvoiceDraft {
  switch (action.type) {
    case "set":
      return { ...state, ...action.patch };
    case "setDocumentType": {
      // A factura global precisa de período; por omissão, do início do mês à data de emissão.
      const period =
        action.documentType === "global_invoice"
          ? state.period ?? { start: `${state.issueDate.slice(0, 8)}01`, end: state.issueDate }
          : undefined;
      return {
        ...state,
        documentType: action.documentType,
        period,
        advanceIds: action.documentType === "invoice" ? state.advanceIds : undefined,
        lines:
          action.documentType === "global_invoice"
            ? state.lines.map((l) => ({ ...l, operationDate: l.operationDate ?? state.issueDate }))
            : state.lines.map(withoutOperationDate),
      };
    }
    case "setCustomer":
      return { ...state, customer: action.customer };
    case "setPaymentTerm":
      return {
        ...state,
        paymentTermId: action.termId,
        dueDate: dueDateFor(state.issueDate, action.termId, state.dueDate),
      };
    case "setIssueDate":
      return {
        ...state,
        issueDate: action.issueDate,
        dueDate: isValidIsoDate(action.issueDate)
          ? dueDateFor(action.issueDate, state.paymentTermId, state.dueDate)
          : state.dueDate,
      };
    case "updateLine":
      return {
        ...state,
        lines: state.lines.map((l) => (l.key === action.key ? { ...l, ...action.patch } : l)),
      };
    case "addLine":
      return { ...state, lines: [...state.lines, datedFor(state, newLine(action.key, undefined, action.taxRateId))] };
    case "removeLine":
      return { ...state, lines: state.lines.filter((l) => l.key !== action.key) };
    case "addCatalogItems": {
      // Substitui a primeira linha se ainda estiver vazia.
      const blank = (l: DraftLine) => !l.description.trim() && !l.unitPrice.trim();
      const kept = state.lines.length === 1 && blank(state.lines[0]) ? [] : state.lines;
      return { ...state, lines: [...kept, ...action.items.map(({ key, item }) => datedFor(state, newLine(key, item)))] };
    }
    case "replace":
      return action.draft;
  }
}
