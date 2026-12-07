import { Money, parseDecimalInput } from "./money.ts";
import type { DraftLine, InvoiceDraft } from "./draft.ts";
import type { LineInput } from "./calculate.ts";
import { NO_TAX, type TaxRate } from "../config/tax-rates.ts";
import { findExemptionReason } from "../../fiscal-engine/catalog/agt-exemption-reasons.ts";
import { getDocumentType } from "../config/document-types.ts";
import { isValidIsoDate } from "../config/commercial-terms.ts";
import { isOperationType } from "../../agt/mapping/operation-types.ts";
import { isAgtConvertibleType } from "../../agt/mapping/document-types.ts";
import { isAngola } from "../../customers/domain/customer-form.ts";

export type LineErrors = Partial<
  Record<"description" | "quantity" | "unitPrice" | "discountPercent" | "taxRateId" | "exemptionCode" | "operationDate" | "operationType", string>
>;

export type DraftErrors = {
  documentType?: string;
  customer?: string;
  issueDate?: string;
  dueDate?: string;
  lines?: string;
  /** Nota de crédito/débito: documento de origem. */
  origin?: string;
  /** Nota de crédito/débito: motivo. */
  reason?: string;
  /** Factura global: período. */
  period?: string;
  /** Factura final: adiantamentos ligados. */
  advances?: string;
  lineErrors: Record<string, LineErrors>;
};

const TOP_LEVEL = ["documentType", "customer", "issueDate", "dueDate", "lines", "origin", "reason", "period", "advances"] as const;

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

  const type = getDocumentType(draft.documentType);
  if (!type.available) errors.documentType = "Este tipo de documento ainda não está disponível.";
  else if (type.fromOrigin && !draft.origin) errors.documentType = type.fromOrigin;
  if (!draft.customer || !draft.customer.name.trim()) errors.customer = "Seleccione ou crie um cliente.";
  if (!isValidIsoDate(draft.issueDate)) errors.issueDate = "Data de emissão inválida.";
  if (!isValidIsoDate(draft.dueDate)) errors.dueDate = "Data de vencimento inválida.";
  else if (isValidIsoDate(draft.issueDate) && draft.dueDate < draft.issueDate) {
    errors.dueDate = "O vencimento não pode ser anterior à emissão.";
  }

  const global = draft.documentType === "global_invoice";
  if (global) errors.period = periodError(draft);

  if (draft.lines.length === 0) errors.lines = "Adicione pelo menos uma linha.";
  for (const line of draft.lines) {
    const le = validateLine(line, rates);
    if (global) {
      const dateError = operationDateError(line.operationDate, draft);
      if (dateError) le.operationDate = dateError;
    }
    if (Object.keys(le).length) errors.lineErrors[line.key] = le;
  }
  if (!errors.period) delete errors.period;
  return errors;
}

export const AGT_FREE_LINE = "Para a AGT, escolha o artigo no catálogo: cada linha precisa de código e unidade.";

/**
 * Com a emissão fiscal aberta (homologação da AGT), o que a conversão para o registarFactura exige e o editor
 * consegue mostrar antes de emitir: artigo com código e unidade, tipo de operação e cliente de Angola. O
 * servidor volta a verificar tudo na emissão (`agt/emission/issue-number.ts`).
 */
export function validateForAgt(draft: InvoiceDraft): DraftErrors {
  const errors: DraftErrors = { lineErrors: {} };
  if (!isAgtConvertibleType(draft.documentType)) return errors;
  if (draft.customer && draft.customer.name.trim() && !isAngola(draft.customer.country)) {
    errors.customer = "Para a AGT, por agora só clientes de Angola.";
  }
  for (const line of draft.lines) {
    const le: LineErrors = {};
    if (!line.code.trim() || !line.unit.trim()) le.description = AGT_FREE_LINE;
    if (!isOperationType(line.operationType)) le.operationType = "Escolha o tipo de operação.";
    if (Object.keys(le).length) errors.lineErrors[line.key] = le;
  }
  return errors;
}

/** Factura global: o período tem de ser válido e terminar até à data de emissão [ARQ]. */
function periodError(draft: InvoiceDraft): string | undefined {
  const p = draft.period;
  if (!p || !isValidIsoDate(p.start) || !isValidIsoDate(p.end)) return "Indique o período que esta factura agrega.";
  if (p.start > p.end) return "O início do período não pode ser depois do fim.";
  if (isValidIsoDate(draft.issueDate) && p.end > draft.issueDate) return "O período não pode terminar depois da data de emissão.";
  return undefined;
}

/** AGT: `operationDate` é obrigatório nas linhas da factura global. */
function operationDateError(date: string | undefined, draft: InvoiceDraft): string | undefined {
  if (!date || !isValidIsoDate(date)) return "Indique a data da operação.";
  const p = draft.period;
  if (p && isValidIsoDate(p.start) && isValidIsoDate(p.end) && (date < p.start || date > p.end)) return "Fora do período da factura.";
  return undefined;
}

/** Junta erros de várias verificações (os primeiros ganham em caso de repetição). */
export function mergeErrors(base: DraftErrors, extra: Partial<DraftErrors>): DraftErrors {
  const merged: DraftErrors = { ...extra, ...base, lineErrors: { ...base.lineErrors } };
  for (const [key, le] of Object.entries(extra.lineErrors ?? {})) {
    merged.lineErrors[key] = { ...le, ...merged.lineErrors[key] };
  }
  for (const k of TOP_LEVEL) if (!merged[k]) delete merged[k];
  return merged;
}

export function countErrors(errors: DraftErrors): number {
  const top = TOP_LEVEL.filter((k) => errors[k]).length;
  return top + Object.values(errors.lineErrors).reduce((n, le) => n + Object.keys(le).length, 0);
}
