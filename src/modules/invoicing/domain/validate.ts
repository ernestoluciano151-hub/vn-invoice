import { Money, parseDecimalInput } from "./money.ts";
import type { DraftLine, InvoiceDraft } from "./draft.ts";
import type { LineInput } from "./calculate.ts";
import { NO_TAX, type TaxRate } from "../config/tax-rates.ts";
import { findExemptionReason } from "../../fiscal-engine/catalog/agt-exemption-reasons.ts";
import { getDocumentType } from "../config/document-types.ts";
import { isValidIsoDate } from "../config/commercial-terms.ts";

export type LineErrors = Partial<Record<"description" | "quantity" | "unitPrice" | "discountPercent" | "taxRateId" | "exemptionCode", string>>;

export type DraftErrors = {
  documentType?: string;
  customer?: string;
  issueDate?: string;
  dueDate?: string;
  lines?: string;
  lineErrors: Record<string, LineErrors>;
};

/** Converte uma linha escrita para valores canónicos; campos inválidos passam a 0 (só para pré-visualizar). */
export function toLineInput(line: DraftLine): LineInput {
  return {
    quantity: parseDecimalInput(line.quantity) ?? "0",
    unitPrice: parseDecimalInput(line.unitPrice) ?? "0",
    discountPercent: parseDecimalInput(line.discountPercent) ?? "0",
    taxRateId: line.taxRateId,
  };
}

function validateLine(line: DraftLine, rates: readonly TaxRate[]): LineErrors {
  const e: LineErrors = {};
  if (!line.description.trim()) e.description = "Indique a descrição.";

  const qty = parseDecimalInput(line.quantity);
  if (qty === null) e.quantity = "Quantidade inválida.";
  else if (!new Money(qty).gt(0)) e.quantity = "A quantidade tem de ser superior a 0.";
  else if (new Money(qty).decimalPlaces() > 6) e.quantity = "Máximo de 6 casas decimais.";

  const price = parseDecimalInput(line.unitPrice);
  if (price === null) e.unitPrice = "Preço inválido.";
  else if (new Money(price).isNegative()) e.unitPrice = "O preço não pode ser negativo.";
  else if (new Money(price).decimalPlaces() > 6) e.unitPrice = "Máximo de 6 casas decimais.";

  const disc = parseDecimalInput(line.discountPercent || "0");
  if (disc === null) e.discountPercent = "Desconto inválido.";
  else if (new Money(disc).lt(0) || new Money(disc).gt(100)) e.discountPercent = "Entre 0 e 100.";

  const rate = rates.find((r) => r.id === line.taxRateId);
  if (!rate) e.taxRateId = "Taxa não configurada.";
  else if (!rate.confirmed) e.taxRateId = "Taxa ainda não confirmada.";
  // Com taxas reais activas, "sem imposto" deixa de ser uma escolha: IVA ou isenção com motivo.
  else if (rate.id === NO_TAX.id && rates.some((r) => r.kind !== "none" && r.confirmed)) e.taxRateId = "Escolha a taxa de IVA.";
  else if (rate.requiresExemptionReason && !findExemptionReason(line.exemptionCode)) e.exemptionCode = "Escolha o motivo de isenção.";
  return e;
}

/**
 * Validação partilhada entre o editor e (na Fase 3) o servidor.
 * O servidor volta a validar tudo — o frontend nunca é a fonte de verdade.
 */
export function validateDraft(draft: InvoiceDraft, rates: readonly TaxRate[]): DraftErrors {
  const errors: DraftErrors = { lineErrors: {} };

  if (!getDocumentType(draft.documentType).available) {
    errors.documentType = "Este tipo de documento ainda não está disponível.";
  }
  if (!draft.customer || !draft.customer.name.trim()) errors.customer = "Seleccione ou crie um cliente.";
  if (!isValidIsoDate(draft.issueDate)) errors.issueDate = "Data de emissão inválida.";
  if (!isValidIsoDate(draft.dueDate)) errors.dueDate = "Data de vencimento inválida.";
  else if (isValidIsoDate(draft.issueDate) && draft.dueDate < draft.issueDate) {
    errors.dueDate = "O vencimento não pode ser anterior à emissão.";
  }

  if (draft.lines.length === 0) errors.lines = "Adicione pelo menos uma linha.";
  for (const line of draft.lines) {
    const le = validateLine(line, rates);
    if (Object.keys(le).length) errors.lineErrors[line.key] = le;
  }
  return errors;
}

export function countErrors(errors: DraftErrors): number {
  const top = (["documentType", "customer", "issueDate", "dueDate", "lines"] as const).filter((k) => errors[k]).length;
  return top + Object.values(errors.lineErrors).reduce((n, le) => n + Object.keys(le).length, 0);
}
