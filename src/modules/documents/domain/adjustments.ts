/**
 * Nota de crédito e nota de débito (puro, sem I/O).
 *
 * - Nascem sempre de um documento emitido, ficam ligadas a ele e levam motivo
 *   (DP 71/25; AGT `referenceInfo {reference, reason}` obrigatório na NC).
 * - A nota de crédito leva a menção «anulação» ou «rectificação» (DP 71/25).
 *   Decisão interna [ARQ]: «anulação» credita tudo o que falta creditar;
 *   «rectificação» credita uma parte.
 * - Linhas da nota de crédito: só as do documento de origem, com a mesma taxa,
 *   sem passar a quantidade da origem nem o valor que ainda falta creditar [ARQ].
 *   O limite é o valor, porque uma rectificação de preço credita parte do valor
 *   sem devolver unidades.
 * - Ordem segura (regra observada no FactPlus, base legal por confirmar): não se
 *   credita um documento com recibos emitidos; anula-se primeiro o recibo.
 */
import { Money, ZERO, formatDecimalInput, formatMoney, formatQuantity, parseDecimalInput } from "../../invoicing/domain/money.ts";
import { calculateLine } from "../../invoicing/domain/calculate.ts";
import { toLineInput, type DraftErrors, type LineErrors } from "../../invoicing/domain/validate.ts";
import { PAYMENT_TERMS, addDaysIso } from "../../invoicing/config/commercial-terms.ts";
import type { DraftLine, InvoiceDraft } from "../../invoicing/domain/draft.ts";
import { LOCAL_ACTOR, newDocument, validateReason, type Result } from "./lifecycle.ts";
import { ADJUSTABLE_TYPES, isIssued, issuedAdjustments, issuedReceiptsFor, sameCustomer } from "./settlement.ts";
import type { StoredDocument } from "../stored.ts";

export type AdjustmentKind = "credit_note" | "debit_note";

const KIND_LABEL: Record<AdjustmentKind, string> = { credit_note: "nota de crédito", debit_note: "nota de débito" };

/** Por linha do documento de origem: quantidade facturada, quantidade ainda não devolvida e valor (sem imposto) por creditar. */
export type Remaining = { originalQuantity: Money; quantity: Money; base: Money };

/** Base (sem imposto) de uma linha, com a mesma regra de arredondamento do documento. */
function lineBase(line: DraftLine): Money {
  return new Money(calculateLine(toLineInput(line), undefined).base);
}

/** Por linha do documento de origem, o que ainda não foi creditado por notas de crédito emitidas. */
export function remainingToCredit(origin: StoredDocument, all: readonly StoredDocument[], excludeId?: string): Map<string, Remaining> {
  const remaining = new Map<string, Remaining>();
  origin.draft.lines.forEach((l, i) => {
    const quantity = new Money(parseDecimalInput(l.quantity) ?? "0");
    remaining.set(l.key, {
      originalQuantity: quantity,
      quantity,
      base: new Money(origin.totals?.lines[i]?.base ?? lineBase(l)),
    });
  });
  for (const nc of issuedAdjustments(origin.id, all, "credit_note")) {
    if (nc.id === excludeId) continue;
    nc.draft.lines.forEach((l, i) => {
      const r = l.originLineKey ? remaining.get(l.originLineKey) : undefined;
      if (!r) return;
      r.quantity = r.quantity.minus(parseDecimalInput(l.quantity) ?? "0");
      r.base = r.base.minus(nc.totals?.lines[i]?.base ?? lineBase(l));
    });
  }
  for (const r of remaining.values()) {
    if (r.quantity.isNegative()) r.quantity = ZERO;
    if (r.base.isNegative()) r.base = ZERO;
  }
  return remaining;
}

function hasSomethingToCredit(remaining: Map<string, Remaining>): boolean {
  return [...remaining.values()].some((r) => r.base.gt(0));
}

function receiptBlocker(origin: StoredDocument, all: readonly StoredDocument[]): string | null {
  const receipts = issuedReceiptsFor(origin.id, all);
  if (!receipts.length) return null;
  const names = receipts.map((r) => r.number).join(", ");
  return receipts.length === 1
    ? `Este documento tem o recibo ${names}. Anule primeiro o recibo e depois crie a nota de crédito.`
    : `Este documento tem os recibos ${names}. Anule primeiro os recibos e depois crie a nota de crédito.`;
}

/** Porque não se pode criar a nota a partir deste documento (vazio = pode). */
export function adjustmentBlockers(origin: StoredDocument, kind: AdjustmentKind, all: readonly StoredDocument[]): string[] {
  if (!isIssued(origin)) return [`Só se cria uma ${KIND_LABEL[kind]} a partir de um documento emitido.`];
  if (!ADJUSTABLE_TYPES.includes(origin.type)) return [`Este tipo de documento não aceita ${KIND_LABEL[kind]}.`];
  if (kind === "debit_note") return [];
  const reasons: string[] = [];
  const blocker = receiptBlocker(origin, all);
  if (blocker) reasons.push(blocker);
  if (!hasSomethingToCredit(remainingToCredit(origin, all))) reasons.push("Este documento já foi todo creditado.");
  return reasons;
}

/**
 * Linhas da origem que ainda têm valor por creditar, com a quantidade por
 * devolver (ou a facturada, se já foram todas devolvidas e falta só valor).
 */
export function creditLines(origin: StoredDocument, all: readonly StoredDocument[], excludeId: string | undefined, lineKey: () => string): DraftLine[] {
  const remaining = remainingToCredit(origin, all, excludeId);
  return origin.draft.lines
    .filter((l) => remaining.get(l.key)?.base.gt(0))
    .map((l) => {
      const r = remaining.get(l.key)!;
      const quantity = formatDecimalInput(r.quantity.gt(0) ? r.quantity : r.originalQuantity);
      const copy: DraftLine = { ...l, key: lineKey(), quantity, originLineKey: l.key };
      delete copy.operationDate;
      return copy;
    });
}

function dueFor(draft: InvoiceDraft, issueDate: string): string {
  const days = PAYMENT_TERMS.find((t) => t.id === draft.paymentTermId)?.days;
  return days === null || days === undefined ? issueDate : addDaysIso(issueDate, days);
}

/**
 * Rascunho de nota de crédito (com as linhas que faltam creditar) ou de nota de
 * débito (sem linhas: o que se debita a mais escreve-se à mão), ligado à origem.
 */
export function createAdjustment(
  origin: StoredDocument,
  kind: AdjustmentKind,
  id: string,
  now: string,
  today: string,
  all: readonly StoredDocument[],
  lineKey: () => string,
): Result<{ adjustment: StoredDocument; origin: StoredDocument }> {
  const blockers = adjustmentBlockers(origin, kind, all);
  if (blockers.length) return { ok: false, reasons: blockers };

  const lines = kind === "credit_note" ? creditLines(origin, all, undefined, lineKey) : [];

  const draft: InvoiceDraft = {
    ...origin.draft,
    documentType: kind,
    issueDate: today,
    paymentTermId: kind === "credit_note" ? "immediate" : origin.draft.paymentTermId,
    dueDate: kind === "credit_note" ? today : dueFor(origin.draft, today),
    notes: "",
    lines,
    origin: {
      documentId: origin.id,
      number: origin.number ?? "",
      type: origin.type,
      issueDate: origin.draft.issueDate,
      mention: kind === "credit_note" ? "rectificação" : null,
      reason: "",
    },
    period: undefined,
    advanceIds: undefined,
  };
  const adjustment = newDocument(id, draft, now);
  adjustment.links = [{ id: origin.id, type: origin.type, number: origin.number, relation: "adjusts" }];
  adjustment.history = [{ at: now, action: "created", actor: LOCAL_ACTOR, detail: `A partir de ${origin.number}` }];

  return {
    ok: true,
    value: {
      adjustment,
      origin: { ...origin, links: [...origin.links, { id, type: kind, number: null, relation: "adjusted_by" }], updatedAt: now },
    },
  };
}

/**
 * Verificações próprias da nota de crédito/débito, no formato dos erros do editor.
 * O documento de origem é procurado em `all`; `selfId` é o da própria nota.
 */
export function validateAdjustment(draft: InvoiceDraft, all: readonly StoredDocument[], selfId: string | null): Partial<DraftErrors> {
  if (draft.documentType !== "credit_note" && draft.documentType !== "debit_note") return {};
  const errors: Partial<DraftErrors> & { lineErrors: Record<string, LineErrors> } = { lineErrors: {} };
  const ref = draft.origin;
  if (!ref) return { origin: "Falta o documento de origem. Crie a nota a partir da página da factura.", lineErrors: {} };

  const reasonError = validateReason(ref.reason);
  if (reasonError) errors.reason = reasonError;

  const origin = all.find((d) => d.id === ref.documentId);
  if (!origin || !isIssued(origin)) {
    errors.origin = `O documento de origem ${ref.number} não está emitido neste navegador.`;
    return errors;
  }
  if (!sameCustomer(draft.customer, origin.draft.customer)) errors.origin = "O cliente tem de ser o do documento de origem.";
  if (draft.issueDate < origin.draft.issueDate) errors.issueDate = "A data não pode ser anterior à do documento de origem.";
  if (draft.documentType === "debit_note") return errors;

  if (ref.mention !== "anulação" && ref.mention !== "rectificação") errors.reason = "Escolha anulação ou rectificação.";
  const blocker = receiptBlocker(origin, all);
  if (blocker) errors.origin = blocker;

  const remaining = remainingToCredit(origin, all, selfId ?? undefined);
  const originLines = new Map(origin.draft.lines.map((l) => [l.key, l]));
  const seen = new Set<string>();
  for (const line of draft.lines) {
    const le: LineErrors = {};
    const src = line.originLineKey ? originLines.get(line.originLineKey) : undefined;
    const left = line.originLineKey ? remaining.get(line.originLineKey) : undefined;
    if (!src || !left) le.description = "Esta linha não existe no documento de origem.";
    else if (seen.has(src.key)) le.description = "Esta linha do documento de origem já está na nota.";
    else {
      seen.add(src.key);
      const qty = parseDecimalInput(line.quantity);
      if (qty && new Money(qty).gt(left.originalQuantity)) le.quantity = `A origem só tem ${formatQuantity(left.originalQuantity)}.`;
      else if (lineBase(line).gt(left.base)) le.unitPrice = `Passa o que falta creditar nesta linha (${formatMoney(left.base)}).`;
      if (line.taxRateId !== src.taxRateId || (line.exemptionCode ?? null) !== (src.exemptionCode ?? null)) {
        le.taxRateId = "Tem de ser a taxa do documento de origem.";
      }
    }
    if (Object.keys(le).length) errors.lineErrors[line.key] = le;
  }

  if (ref.mention === "anulação") {
    const complete = [...remaining.entries()]
      .filter(([, r]) => r.base.gt(0))
      .every(([key, r]) => {
        const line = draft.lines.find((l) => l.originLineKey === key);
        return line !== undefined && lineBase(line).eq(r.base);
      });
    if (!complete) errors.lines = "Na anulação credita-se tudo o que falta creditar. Para creditar só uma parte, escolha rectificação.";
  }
  return errors;
}
