/**
 * Ligações entre documentos que dependem de outros documentos (puro, sem I/O):
 * adiantamentos usados numa factura final e o que muda nos documentos
 * relacionados quando uma nota, um recibo ou uma factura final é emitida.
 *
 * Adiantamento: a factura final fica ligada às facturas de adiantamento do
 * mesmo cliente. Como se deduz o adiantamento na factura final está por
 * confirmar com o contabilista (P-LEG-09), por isso a ligação não mexe no total.
 */
import { Money, formatMoney } from "../../invoicing/domain/money.ts";
import type { InvoiceDraft } from "../../invoicing/domain/draft.ts";
import type { DraftErrors } from "../../invoicing/domain/validate.ts";
import { LOCAL_ACTOR } from "./lifecycle.ts";
import { isIssued, sameCustomer, settlement } from "./settlement.ts";
import type { DocumentLink, StoredDocument } from "../stored.ts";
import type { DocumentEvent } from "../types.ts";

/** A factura emitida que já usa este adiantamento (se houver), sem contar `selfId`. */
function usedBy(advance: StoredDocument, all: readonly StoredDocument[], selfId: string | null): StoredDocument | undefined {
  return all.find((d) => d.id !== selfId && d.type === "invoice" && isIssued(d) && d.draft.advanceIds?.includes(advance.id));
}

/** Facturas de adiantamento emitidas do cliente que ainda não estão numa factura final emitida. */
export function availableAdvances(draft: InvoiceDraft, all: readonly StoredDocument[], selfId: string | null): StoredDocument[] {
  return all.filter(
    (d) => d.type === "advance_invoice" && isIssued(d) && sameCustomer(d.draft.customer, draft.customer) && !usedBy(d, all, selfId),
  );
}

export function validateAdvances(draft: InvoiceDraft, all: readonly StoredDocument[], selfId: string | null): Partial<DraftErrors> {
  const ids = draft.advanceIds ?? [];
  if (draft.documentType !== "invoice" || ids.length === 0) return {};
  for (const id of ids) {
    const fa = all.find((d) => d.id === id);
    if (!fa || fa.type !== "advance_invoice" || !isIssued(fa)) return { advances: "Um dos adiantamentos já não está emitido. Retire-o da lista.", lineErrors: {} };
    if (!sameCustomer(fa.draft.customer, draft.customer)) return { advances: `O adiantamento ${fa.number} é de outro cliente.`, lineErrors: {} };
    const other = usedBy(fa, all, selfId);
    if (other) return { advances: `O adiantamento ${fa.number} já está na ${other.number}.`, lineErrors: {} };
  }
  return {};
}

/** Acrescenta a ligação ou actualiza o número dela (o rascunho ligado passou a ter número). */
export function withLink(doc: StoredDocument, link: DocumentLink): StoredDocument["links"] {
  const exists = doc.links.some((l) => l.id === link.id && l.relation === link.relation);
  return exists ? doc.links.map((l) => (l.id === link.id && l.relation === link.relation ? link : l)) : [...doc.links, link];
}

function touch(doc: StoredDocument, now: string, link: DocumentLink, event: Omit<DocumentEvent, "at" | "actor">): StoredDocument {
  return { ...doc, links: withLink(doc, link), updatedAt: now, history: [...doc.history, { at: now, actor: LOCAL_ACTOR, ...event }] };
}

/**
 * Documentos relacionados actualizados depois de `issued` ser emitido:
 * origem da nota (crédito/débito), documentos pagos pelo recibo e adiantamentos
 * usados pela factura final, e o documento rejeitado que uma correcção corrige (F7). Devolve só os que mudam.
 */
export function issueEffects(issued: StoredDocument, all: readonly StoredDocument[], now: string): StoredDocument[] {
  const corrected = issued.draft.correction ? all.find((d) => d.id === issued.draft.correction!.documentId && d.id !== issued.id) : undefined;
  const correction = corrected
    ? [
        touch(corrected, now, { id: issued.id, type: issued.type, number: issued.number, relation: "corrected_by" }, {
          action: "corrected",
          detail: `Corrigido por ${issued.number}`,
        }),
      ]
    : [];
  return [...correction, ...relatedEffects(issued, all, now)];
}

function relatedEffects(issued: StoredDocument, all: readonly StoredDocument[], now: string): StoredDocument[] {
  const others = all.filter((d) => d.id !== issued.id);
  const withIssued = [...others, issued];
  const find = (id: string) => others.find((d) => d.id === id);
  const self: DocumentLink = { id: issued.id, type: issued.type, number: issued.number, relation: "adjusted_by" };
  const total = issued.totals?.total ?? "0";

  if ((issued.type === "credit_note" || issued.type === "debit_note") && issued.draft.origin) {
    const origin = find(issued.draft.origin.documentId);
    if (!origin) return [];
    const mention = issued.draft.origin.mention ? ` (${issued.draft.origin.mention})` : "";
    return [
      touch(origin, now, self, {
        action: issued.type === "credit_note" ? "credited" : "debited",
        detail: `${issued.number}${mention}: ${formatMoney(total)}. ${issued.draft.origin.reason}`,
      }),
    ];
  }

  if (issued.type === "receipt") {
    return (issued.payment?.allocations ?? []).flatMap((a) => {
      const doc = find(a.documentId);
      if (!doc) return [];
      const open = settlement(doc, withIssued).open;
      return [
        touch(doc, now, { ...self, relation: "settled_by" }, {
          action: "payment_registered",
          detail: `${issued.number}: ${formatMoney(a.amount)}. ${new Money(open).gt(0) ? `Fica em aberto ${formatMoney(open)}.` : "Fica paga."}`,
        }),
      ];
    });
  }

  if (issued.type === "invoice") {
    return (issued.draft.advanceIds ?? []).flatMap((id) => {
      const fa = find(id);
      return fa ? [touch(fa, now, { ...self, relation: "advance_used_by" }, { action: "advance_linked", detail: `Ligado à ${issued.number}` })] : [];
    });
  }
  return [];
}

/** Ligações que o próprio documento leva ao ser emitido (recibo → pagos, factura final → adiantamentos). */
export function ownLinks(doc: StoredDocument, all: readonly StoredDocument[]): DocumentLink[] {
  const number = (id: string) => all.find((d) => d.id === id)?.number ?? null;
  if (doc.type === "receipt") {
    return (doc.payment?.allocations ?? []).map((a) => ({ id: a.documentId, type: all.find((d) => d.id === a.documentId)?.type ?? "invoice", number: a.number, relation: "settles" }));
  }
  if (doc.type === "invoice") {
    return (doc.draft.advanceIds ?? []).map((id) => ({ id, type: "advance_invoice", number: number(id), relation: "uses_advance" }));
  }
  return [];
}

/** Tudo o que se grava na emissão: o documento (com as suas ligações) e os relacionados que mudam. */
export function afterIssue(issued: StoredDocument, all: readonly StoredDocument[], now: string): StoredDocument[] {
  const links = ownLinks(issued, all).reduce((acc, link) => withLink({ ...issued, links: acc }, link), issued.links);
  const final = { ...issued, links };
  return [final, ...issueEffects(final, all, now)];
}
