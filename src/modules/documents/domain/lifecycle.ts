/**
 * Ciclo de vida dos documentos (puro, sem I/O).
 *
 * Pró-forma: rascunho → emitida → aceite ou recusada → convertida em factura;
 * em qualquer momento depois de emitida pode ser anulada com motivo.
 * Factura e factura-recibo: só rascunho até o VN INVOICE estar validado pela AGT
 * e as séries comunicadas (DP 71/25: factura de programa não validado ou de série
 * não comunicada considera-se não emitida).
 */
import { getDocumentType, type DocumentTypeCode } from "../../invoicing/config/document-types.ts";
import { PAYMENT_TERMS, addDaysIso, formatDateIso } from "../../invoicing/config/commercial-terms.ts";
import type { InvoiceDraft } from "../../invoicing/domain/draft.ts";
import type { DocumentTotals } from "../../invoicing/domain/calculate.ts";
import type { DocumentEvent } from "../types.ts";
import type { CompanySnapshot, DeletedDraftRecord, StoredDocument } from "../stored.ts";
import { isAgtConvertibleType } from "../../agt/mapping/document-types.ts";

/** Sem autenticação ainda: todas as acções são deste navegador. */
export const LOCAL_ACTOR = "Utilizador local";
export const MIN_REASON_LENGTH = 5;

export type Result<T> = { ok: true; value: T } | { ok: false; reasons: string[] };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(...reasons: string[]): Result<T> => ({ ok: false, reasons });

/**
 * Prefixos das séries locais. As séries fiscais só existem depois de comunicadas
 * à AGT (o código da série é atribuído por ela). RG para o recibo segue o FactPlus;
 * RC/RG está por decidir (AGT-DOC-05).
 */
const SERIES_PREFIX: Partial<Record<DocumentTypeCode, string>> = {
  proforma: "PP",
  invoice: "FT",
  invoice_receipt: "FR",
  credit_note: "NC",
  debit_note: "ND",
  receipt: "RG",
  advance_invoice: "FA",
  global_invoice: "FG",
};

export function seriesFor(type: DocumentTypeCode, issueDate: string): string {
  return `${SERIES_PREFIX[type] ?? type.toUpperCase()} ${issueDate.slice(0, 4)}`;
}

function event(action: DocumentEvent["action"], at: string, detail?: string): DocumentEvent {
  return detail ? { at, action, actor: LOCAL_ACTOR, detail } : { at, action, actor: LOCAL_ACTOR };
}

export function newDocument(id: string, draft: InvoiceDraft, now: string): StoredDocument {
  return {
    id,
    type: draft.documentType,
    status: "draft",
    number: null,
    series: null,
    sequence: null,
    draft,
    totals: null,
    company: null,
    links: [],
    history: [event("created", now)],
    createdAt: now,
    updatedAt: now,
  };
}

export function updateDraft(doc: StoredDocument, draft: InvoiceDraft, now: string): Result<StoredDocument> {
  if (doc.status !== "draft") return fail("Este documento já foi emitido e não pode ser alterado.");
  return ok({ ...doc, type: draft.documentType, draft, updatedAt: now, history: [...doc.history, event("updated", now)] });
}

/** Mensagem dada quando se tenta emitir um documento fiscal. */
export const FISCAL_ISSUE_BLOCKED =
  "A emissão de facturas fica disponível quando o VN INVOICE estiver validado pela AGT e as séries estiverem comunicadas. Até lá pode preparar e guardar o rascunho.";

export type IssueContext = {
  all: readonly StoredDocument[];
  today: string;
  now: string;
  /** Erros da validação dos dados da empresa (vazio = completos). */
  companyErrors: readonly string[];
  company: CompanySnapshot;
  totals: DocumentTotals;
  /**
   * Emissão fiscal aberta para esta empresa (homologação da AGT, `agt/emission/issue-mode.ts`). Só os tipos que
   * saem para a AGT deixam de estar bloqueados; o número definitivo é o da série da AGT, dado pelo servidor.
   */
  fiscalIssue?: boolean;
  /** Série com que se compara a data do último documento (no servidor, a série da AGT atribuída). */
  series?: string;
};

function lastIssued(all: readonly StoredDocument[], series: string): StoredDocument | undefined {
  return all
    .filter((d) => d.series === series && d.sequence !== null)
    .sort((a, b) => (b.sequence ?? 0) - (a.sequence ?? 0))[0];
}

export function nextSequence(all: readonly StoredDocument[], series: string): number {
  return (lastIssued(all, series)?.sequence ?? 0) + 1;
}

/** Verificações antes de emitir; devolve todos os motivos de uma vez. */
export function issueBlockers(doc: StoredDocument, ctx: Omit<IssueContext, "company" | "totals" | "now">): string[] {
  if (doc.status !== "draft") return ["Este documento já foi emitido."];
  if (!getDocumentType(doc.type).nonFiscal && !(ctx.fiscalIssue && isAgtConvertibleType(doc.type))) return [FISCAL_ISSUE_BLOCKED];
  const reasons: string[] = [];
  if (ctx.companyErrors.length) reasons.push(`Complete os dados da empresa nas configurações: ${ctx.companyErrors.join(", ")}.`);
  const date = doc.draft.issueDate;
  if (date > ctx.today) reasons.push("A data de emissão não pode ser posterior a hoje.");
  const last = lastIssued(ctx.all, ctx.series ?? seriesFor(doc.type, date));
  if (last && last.draft.issueDate > date) {
    reasons.push(`A ${last.number} tem data de ${formatDateIso(last.draft.issueDate)}. A data desta não pode ser anterior.`);
  }
  return reasons;
}

/** Atribui o número seguinte da série e congela empresa e totais. */
export function issueDocument(doc: StoredDocument, ctx: IssueContext): Result<StoredDocument> {
  const blockers = issueBlockers(doc, ctx);
  if (blockers.length) return fail(...blockers);
  const series = seriesFor(doc.type, doc.draft.issueDate);
  const sequence = nextSequence(ctx.all, series);
  const number = `${series}/${sequence}`;
  return ok({
    ...doc,
    status: "issued",
    series,
    sequence,
    number,
    totals: ctx.totals,
    company: ctx.company,
    response: doc.type === "proforma" ? "pending" : undefined,
    issuedAt: ctx.now,
    updatedAt: ctx.now,
    history: [...doc.history, event("issued", ctx.now, number)],
  });
}

export function respondToProforma(doc: StoredDocument, response: "accepted" | "refused", now: string): Result<StoredDocument> {
  if (doc.type !== "proforma" || doc.status !== "issued") return fail("Só uma pró-forma emitida pode ser aceite ou recusada.");
  if (doc.links.some((l) => l.relation === "converted_to")) return fail("Esta pró-forma já foi convertida em factura.");
  return ok({ ...doc, response, updatedAt: now, history: [...doc.history, event(response, now)] });
}

function dueFor(draft: InvoiceDraft, issueDate: string): string {
  const days = PAYMENT_TERMS.find((t) => t.id === draft.paymentTermId)?.days;
  return days === null || days === undefined ? issueDate : addDaysIso(issueDate, days);
}

/** Cópia do conteúdo como novo rascunho, datado de hoje. */
function copyDraft(draft: InvoiceDraft, type: DocumentTypeCode, today: string): InvoiceDraft {
  // Uma cópia nunca é a correcção de um rejeitado: essa ligação só nasce em `createCorrection`.
  const rest = { ...draft };
  delete rest.correction;
  return { ...rest, documentType: type, issueDate: today, dueDate: dueFor(draft, today), lines: draft.lines.map((l) => ({ ...l })) };
}

/** D3 (F7): nota de crédito ou de débito sobre um documento rejeitado pela AGT (servidor e browser). */
export const AGT_ORIGIN_REJECTED = "O documento de origem foi rejeitado pela AGT. Corrija-o primeiro com um documento novo, na página dele.";

/**
 * Correcção de um documento rejeitado pela AGT (F7, [DOC] E46): rascunho novo, do mesmo tipo, com o mesmo
 * conteúdo e a data de hoje, para emendar e emitir com outro número da série da AGT. O rejeitado fica como
 * está, só ganha a ligação. O servidor e a base confirmam que ele está mesmo rejeitado (`agtRejectedNo` vem da
 * «Informação fiscal», lida no servidor).
 */
export function createCorrection(
  rejected: StoredDocument,
  agtRejectedNo: string,
  correctionId: string,
  now: string,
  today: string,
): Result<{ rejected: StoredDocument; correction: StoredDocument }> {
  if (rejected.status !== "issued" || getDocumentType(rejected.type).nonFiscal) return fail("Só se corrige um documento fiscal emitido.");
  if (rejected.links.some((l) => l.relation === "corrected_by")) return fail("Este documento já tem uma correcção.");
  const number = agtRejectedNo.trim();
  if (!number) return fail("O documento não tem número da AGT.");
  const correction = newDocument(correctionId, { ...copyDraft(rejected.draft, rejected.type, today), correction: { documentId: rejected.id, number } }, now);
  correction.links = [{ id: rejected.id, type: rejected.type, number: rejected.number, relation: "corrects" }];
  correction.history = [event("created", now, `Correcção de ${number}, rejeitado pela AGT`)];
  return ok({
    correction,
    rejected: {
      ...rejected,
      links: [...rejected.links, { id: correction.id, type: correction.type, number: null, relation: "corrected_by" }],
      updatedAt: now,
      history: [...rejected.history, event("corrected", now, "Rascunho de correcção criado")],
    },
  });
}

/** Pró-forma emitida → rascunho de factura ligado a ela (e ela marcada como aceite). */
export function convertProformaToInvoice(
  proforma: StoredDocument,
  invoiceId: string,
  now: string,
  today: string,
): Result<{ proforma: StoredDocument; invoice: StoredDocument }> {
  if (proforma.type !== "proforma" || proforma.status !== "issued") return fail("Só uma pró-forma emitida pode ser convertida em factura.");
  if (proforma.response === "refused") return fail("Esta pró-forma foi recusada pelo cliente.");
  const existing = proforma.links.find((l) => l.relation === "converted_to");
  if (existing) return fail("Esta pró-forma já foi convertida em factura.");

  const invoice = newDocument(invoiceId, copyDraft(proforma.draft, "invoice", today), now);
  invoice.links = [{ id: proforma.id, type: "proforma", number: proforma.number, relation: "converted_from" }];
  invoice.history = [event("created", now, `A partir da pró-forma ${proforma.number}`)];
  return ok({
    invoice,
    proforma: {
      ...proforma,
      response: "accepted",
      links: [...proforma.links, { id: invoiceId, type: "invoice", number: null, relation: "converted_to" }],
      updatedAt: now,
      history: [...proforma.history, event("converted", now, "Rascunho de factura criado")],
    },
  });
}

/** Quando o rascunho ligado a este documento é apagado, a ligação sai e fica registado porquê. */
export function detachLink(doc: StoredDocument, linkedId: string, now: string, detail: string): StoredDocument {
  if (!doc.links.some((l) => l.id === linkedId)) return doc;
  return {
    ...doc,
    links: doc.links.filter((l) => l.id !== linkedId),
    updatedAt: now,
    history: [...doc.history, event("updated", now, detail)],
  };
}

/** Duplicar: novo rascunho do mesmo tipo com o mesmo cliente e linhas. */
export function cloneDocument(doc: StoredDocument, newId: string, now: string, today: string): StoredDocument {
  const copy = newDocument(newId, copyDraft(doc.draft, doc.type, today), now);
  copy.links = [{ id: doc.id, type: doc.type, number: doc.number, relation: "cloned_from" }];
  copy.history = [event("cloned", now, doc.number ? `Cópia de ${doc.number}` : "Cópia de um rascunho")];
  return copy;
}

export function validateReason(reason: string): string | null {
  return reason.trim().length >= MIN_REASON_LENGTH ? null : `Indique o motivo (pelo menos ${MIN_REASON_LENGTH} caracteres).`;
}

/** Anular: o documento fica guardado e visível, com o motivo; o número não volta a ser usado. */
export function cancelDocument(doc: StoredDocument, reason: string, now: string): Result<StoredDocument> {
  if (doc.status === "draft") return fail("Um rascunho apaga-se, não se anula.");
  if (doc.status === "cancelled") return fail("Este documento já está anulado.");
  if (doc.type === "receipt") return fail("Um recibo anula-se na página do recibo, que volta a pôr em aberto os documentos pagos.");
  if (!getDocumentType(doc.type).nonFiscal) return fail("Uma factura emitida só se anula com uma nota de crédito.");
  const invalid = validateReason(reason);
  if (invalid) return fail(invalid);
  const text = reason.trim();
  return ok({
    ...doc,
    status: "cancelled",
    cancellation: { at: now, reason: text },
    updatedAt: now,
    history: [...doc.history, event("cancelled", now, text)],
  });
}

/** Apagar um rascunho: devolve o registo que fica no histórico da empresa. */
export function deleteDraft(doc: StoredDocument, reason: string, now: string, recordId: string): Result<DeletedDraftRecord> {
  if (doc.status !== "draft") return fail("Só um rascunho pode ser apagado. Um documento emitido anula-se.");
  const invalid = validateReason(reason);
  if (invalid) return fail(invalid);
  return ok({
    id: recordId,
    documentId: doc.id,
    type: doc.type,
    customerName: doc.draft.customer?.name ?? "",
    reason: reason.trim(),
    at: now,
    actor: LOCAL_ACTOR,
  });
}

export type StatusTone = "success" | "warning" | "danger" | "neutral" | "info";
export type DisplayStatus = {
  key: "draft" | "issued" | "accepted" | "refused" | "converted" | "expired" | "cancelled";
  label: string;
  tone: StatusTone;
};

export function displayStatus(doc: StoredDocument, today: string): DisplayStatus {
  if (doc.status === "draft") return { key: "draft", label: "Rascunho", tone: "neutral" };
  // O recibo é o único tipo masculino.
  const masculine = doc.type === "receipt";
  if (doc.status === "cancelled") return { key: "cancelled", label: masculine ? "Anulado" : "Anulada", tone: "danger" };
  if (doc.type === "proforma") {
    if (doc.links.some((l) => l.relation === "converted_to")) return { key: "converted", label: "Convertida", tone: "success" };
    if (doc.response === "accepted") return { key: "accepted", label: "Aceite", tone: "success" };
    if (doc.response === "refused") return { key: "refused", label: "Recusada", tone: "warning" };
    if (doc.draft.dueDate < today) return { key: "expired", label: "Expirada", tone: "warning" };
  }
  return { key: "issued", label: masculine ? "Emitido" : "Emitida", tone: "info" };
}

/** Dias até ao fim da validade de uma pró-forma emitida e pendente (negativo = já passou). */
export function validityDaysLeft(doc: StoredDocument, today: string): number | null {
  if (doc.type !== "proforma" || doc.status !== "issued" || doc.response !== "pending") return null;
  const ms = Date.parse(`${doc.draft.dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null;
}
