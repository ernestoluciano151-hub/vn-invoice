import type { CompanySettings } from "@/modules/company/types";
import { calculateDocument, type DocumentTotals } from "@/modules/invoicing/domain/calculate";
import { toLineInput } from "@/modules/invoicing/domain/validate";
import { documentTaxRates } from "@/modules/invoicing/config/document-tax-rates";
import type { TaxRate } from "@/modules/invoicing/config/tax-rates";
import { companySnapshot } from "@/modules/documents/domain/snapshot";
import { receiptTotals } from "@/modules/documents/domain/receipts";
import type { StoredDocument } from "@/modules/documents/stored";
import type { DocumentPaperData } from "./document-paper";

export function documentRates(doc: StoredDocument, today: string): readonly TaxRate[] {
  return documentTaxRates(doc.draft.issueDate, today);
}

/** Emitido: totais congelados. Rascunho: calculados agora (o recibo soma o que paga). */
export function documentTotals(doc: StoredDocument, today: string): DocumentTotals {
  if (doc.totals) return doc.totals;
  if (doc.type === "receipt") return receiptTotals(doc.payment);
  return calculateDocument(doc.draft.lines.map(toLineInput), documentRates(doc, today));
}

/** Emitido: dados da empresa do momento da emissão. Rascunho: os actuais. */
export function paperData(doc: StoredDocument, company: CompanySettings, today: string): DocumentPaperData {
  return {
    type: doc.type,
    number: doc.number,
    state: doc.status,
    company: doc.company ?? companySnapshot(company),
    draft: doc.draft,
    totals: documentTotals(doc, today),
    issuedAt: doc.issuedAt,
    rates: documentRates(doc, today),
  };
}

/** Data e hora no fuso de Luanda, para históricos. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-PT", { timeZone: "Africa/Luanda", dateStyle: "short", timeStyle: "short" });
}
