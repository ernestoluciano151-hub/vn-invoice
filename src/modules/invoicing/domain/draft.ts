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
import type { CurrencyCode } from "./money.ts";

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
};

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
};

export function newLine(key: string, item?: CatalogItem): DraftLine {
  return {
    key,
    catalogItemId: item?.id ?? null,
    code: item?.code ?? "",
    description: item?.name ?? "",
    unit: item?.unit ?? "",
    quantity: "1",
    unitPrice: item ? item.unitPrice.replace(".", ",") : "",
    discountPercent: "0",
    taxRateId: NO_TAX.id,
  };
}

export function createInitialDraft(today: string, seriesId: string, firstLineKey: string): InvoiceDraft {
  return {
    documentType: "invoice",
    seriesId,
    customer: null,
    issueDate: today,
    paymentTermId: "net30",
    dueDate: addDaysIso(today, 30),
    paymentMethodId: "bank_transfer",
    currency: "AOA",
    notes: "",
    lines: [newLine(firstLineKey)],
  };
}

export type DraftAction =
  | { type: "set"; patch: Partial<Omit<InvoiceDraft, "lines" | "customer">> }
  | { type: "setCustomer"; customer: Customer | null }
  | { type: "setPaymentTerm"; termId: PaymentTermId }
  | { type: "setIssueDate"; issueDate: string }
  | { type: "updateLine"; key: string; patch: Partial<Omit<DraftLine, "key">> }
  | { type: "addLine"; key: string }
  | { type: "removeLine"; key: string }
  | { type: "addCatalogItems"; items: { key: string; item: CatalogItem }[] }
  | { type: "replace"; draft: InvoiceDraft };

function dueDateFor(issueDate: string, termId: PaymentTermId, current: string): string {
  const term = PAYMENT_TERMS.find((t) => t.id === termId);
  if (!term || term.days === null) return current;
  return addDaysIso(issueDate, term.days);
}

export function draftReducer(state: InvoiceDraft, action: DraftAction): InvoiceDraft {
  switch (action.type) {
    case "set":
      return { ...state, ...action.patch };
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
      return { ...state, lines: [...state.lines, newLine(action.key)] };
    case "removeLine":
      return { ...state, lines: state.lines.filter((l) => l.key !== action.key) };
    case "addCatalogItems": {
      // Substitui a primeira linha se ainda estiver vazia.
      const blank = (l: DraftLine) => !l.description.trim() && !l.unitPrice.trim();
      const kept = state.lines.length === 1 && blank(state.lines[0]) ? [] : state.lines;
      return { ...state, lines: [...kept, ...action.items.map(({ key, item }) => newLine(key, item))] };
    }
    case "replace":
      return action.draft;
  }
}
