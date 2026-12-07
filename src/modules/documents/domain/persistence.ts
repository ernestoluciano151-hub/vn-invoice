/**
 * Regras que o servidor aplica antes de gravar um documento (puro, sem I/O). O browser continua a correr
 * o ciclo de vida (lifecycle.ts); o servidor volta a verificar o que não pode depender do browser:
 * a passagem de estado, a emissão (bloqueios e número seguinte da série) e a permissão necessária.
 * A imutabilidade dos campos fiscais é garantida também pela base de dados (trigger `document_guard`).
 */
import { issueBlockers, nextSequence, seriesFor } from "./lifecycle.ts";
import { receiptTotals } from "./receipts.ts";
import type { StoredDocument } from "../stored.ts";
import type { DocumentTotals } from "../../invoicing/domain/calculate.ts";
import { toLineInput } from "../../invoicing/domain/validate.ts";
import { issuanceTotals } from "../../fiscal-engine/issuance.ts";

export type DocumentPermission =
  | { resource: "invoice"; action: "create" | "issue" | "cancel" }
  | { resource: "payment"; action: "register" | "delete" };

export const NUMBER_TAKEN =
  "Outro documento acabou de ser emitido nesta série. Abra o documento de novo e volte a emitir para receber o número seguinte.";

/** Permissão que uma alteração exige (o recibo segue as permissões de pagamentos). */
export function requiredDocumentPermission(before: StoredDocument | undefined, after: StoredDocument): DocumentPermission {
  const receipt = after.type === "receipt";
  if (after.status === "cancelled" && before?.status !== "cancelled") {
    return receipt ? { resource: "payment", action: "delete" } : { resource: "invoice", action: "cancel" };
  }
  if (after.status === "issued" && before?.status !== "issued") {
    return receipt ? { resource: "payment", action: "register" } : { resource: "invoice", action: "issue" };
  }
  return receipt ? { resource: "payment", action: "register" } : { resource: "invoice", action: "create" };
}

/**
 * Histórico como o servidor o grava: os eventos já guardados ficam como estavam (o browser não os reescreve)
 * e cada evento novo leva o nome de quem tem a sessão, nunca o que o browser escreveu.
 */
export function withServerHistory(before: StoredDocument | undefined, doc: StoredDocument, actor: string): StoredDocument {
  const kept = before?.history ?? [];
  const added = doc.history.slice(kept.length).map((event) => ({ ...event, actor }));
  return { ...doc, history: [...kept, ...added] };
}

export type DocumentChangeContext = {
  /** Documentos numerados da série do documento a emitir (só usado na emissão). */
  seriesDocs: readonly StoredDocument[];
  today: string;
  companyErrors: readonly string[];
  /**
   * Emissão em homologação da AGT (F4 parte 2): o número é o da série da AGT atribuída na transacção
   * (série «FT FT6325S2C», sequência 7, número «FT FT6325S2C/7», igual ao documentNo da AGT).
   */
  agt?: { series: string; sequence: number };
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Troca um número por outro num texto, sem tocar em números maiores (PP 2026/1 não apanha PP 2026/12). */
function replaceNumber(text: string, from: string, to: string): string {
  return text.replace(new RegExp(`${escape(from)}(?!\\d)`, "g"), to);
}

/**
 * Na emissão, o número é do servidor: se outra emissão da mesma série chegou primeiro, o documento recebe
 * o número seguinte livre (o histórico acompanha). Devolve o documento como deve ser gravado.
 */
export function assignNumber(doc: StoredDocument, seriesDocs: readonly StoredDocument[]): StoredDocument {
  const series = seriesFor(doc.type, doc.draft.issueDate);
  return withNumber(doc, series, nextSequence(seriesDocs, series));
}

/**
 * O número da série da AGT passa a ser o número do documento: «FT FT6325S2C/7» é ao mesmo tempo o `number` e o
 * `documentNo` da AGT, por isso o ecrã, o PDF e os emails mostram só o da AGT (decisão de 07/12/2026).
 */
export function assignAgtNumber(doc: StoredDocument, agt: { series: string; sequence: number }): StoredDocument {
  return withNumber(doc, agt.series, agt.sequence);
}

function withNumber(doc: StoredDocument, series: string, sequence: number): StoredDocument {
  const number = `${series}/${sequence}`;
  if (doc.series === series && doc.sequence === sequence && doc.number === number) return doc;
  const previous = doc.number;
  return {
    ...doc,
    series,
    sequence,
    number,
    history: doc.history.map((e) =>
      e.action === "issued" && e.at === doc.issuedAt ? { ...e, detail: number } : previous && e.detail ? { ...e, detail: replaceNumber(e.detail, previous, number) } : e,
    ),
  };
}

/** Documentos ligados gravados na mesma operação passam a mostrar o número atribuído pelo servidor. */
export function followRenumber(doc: StoredDocument, renamed: { id: string; from: string; to: string; at: string }): StoredDocument {
  if (!doc.links.some((l) => l.id === renamed.id)) return doc;
  return {
    ...doc,
    links: doc.links.map((l) => (l.id === renamed.id ? { ...l, number: renamed.to } : l)),
    history: doc.history.map((e) => (e.at === renamed.at && e.detail ? { ...e, detail: replaceNumber(e.detail, renamed.from, renamed.to) } : e)),
  };
}

/** Motivos para recusar a alteração; vazio quando pode ser gravada. */
export function documentChangeErrors(before: StoredDocument | undefined, after: StoredDocument, ctx: DocumentChangeContext): string[] {
  if (!before) {
    return after.status === "draft" && after.number === null ? [] : ["Um documento novo começa sempre como rascunho."];
  }
  if (before.status !== "draft") {
    if (after.status === "draft") return ["Um documento emitido não volta a rascunho."];
    if (before.status === "cancelled" && after.status !== "cancelled") return ["Um documento anulado não volta a ser válido."];
    return [];
  }
  if (after.status === "cancelled") return ["Um rascunho não se anula. Apague-o com o motivo."];
  if (after.status === "draft") return after.number === null ? [] : ["Um rascunho não tem número."];

  // Emissão: os mesmos bloqueios do browser, com os dados da base de dados.
  const blockers = issueBlockers(
    { ...after, status: "draft" },
    { all: ctx.seriesDocs, today: ctx.today, companyErrors: ctx.companyErrors, fiscalIssue: Boolean(ctx.agt), series: ctx.agt?.series },
  );
  if (blockers.length) return blockers;
  const series = ctx.agt?.series ?? seriesFor(after.type, after.draft.issueDate);
  const sequence = ctx.agt?.sequence ?? nextSequence(ctx.seriesDocs, series);
  if (after.series !== series || after.sequence !== sequence || after.number !== `${series}/${sequence}`) return [NUMBER_TAKEN];
  return [];
}

export const TOTALS_CHANGED = "Os valores deste documento mudaram desde que o abriu. Reveja os totais e volte a emitir.";
export const TAX_RULE_NOT_APPLICABLE =
  "Uma das taxas de imposto das linhas não pode ser aplicada na data do documento. Escolha outra taxa e volte a emitir.";

const MONEY_FIELDS = ["subtotal", "discountTotal", "netTotal", "taxTotal", "total"] as const;

/** Os mesmos valores, campo a campo (linhas, totais e quadro de impostos). */
export function sameTotals(a: DocumentTotals | null | undefined, b: DocumentTotals): boolean {
  if (!a) return false;
  if (MONEY_FIELDS.some((f) => a[f] !== b[f])) return false;
  if (a.lines.length !== b.lines.length || a.taxes.length !== b.taxes.length) return false;
  const lineSame = a.lines.every((l, i) => (["gross", "discount", "base", "tax", "total"] as const).every((f) => l[f] === b.lines[i][f]));
  const taxSame = a.taxes.every((t, i) => (["taxRateId", "label", "ratePercent", "base", "tax"] as const).every((f) => t[f] === b.taxes[i][f]));
  return lineSame && taxSame;
}

/**
 * Totais a congelar na emissão, calculados no servidor: o Fiscal Engine com o catálogo real na data do
 * documento (o recibo soma as imputações). Os totais que vêm do browser só confirmam que a pessoa viu
 * os mesmos valores; se forem outros, a emissão é recusada em vez de congelar números que ninguém viu.
 */
export function issuanceTotalsFor(doc: StoredDocument): { ok: true; totals: DocumentTotals } | { ok: false; error: string } {
  if (doc.type === "receipt") {
    const totals = receiptTotals(doc.payment);
    return sameTotals(doc.totals, totals) ? { ok: true, totals } : { ok: false, error: TOTALS_CHANGED };
  }
  const server = issuanceTotals(doc.draft.lines.map(toLineInput), doc.draft.issueDate);
  if (!server.issuable) return { ok: false, error: TAX_RULE_NOT_APPLICABLE };
  if (!sameTotals(doc.totals, server.totals)) return { ok: false, error: TOTALS_CHANGED };
  return { ok: true, totals: server.totals };
}
