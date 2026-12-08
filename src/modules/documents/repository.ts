/**
 * Gravação de documentos no Postgres (infraestrutura). Recebe sempre o cliente preso à empresa activa
 * (`scopedToTenant`), dentro de uma transacção. A numeração lê-se depois de um bloqueio por empresa e série;
 * a unicidade e a imutabilidade dos documentos numerados são garantidas também pela base de dados.
 */
import type { Prisma } from "../../generated/prisma/client.ts";
import type { scopedToTenant } from "../tenancy/tenant-client.ts";
import { NOT_ALLOWED, type Action } from "../authorization/domain/permissions.ts";
import { EMPTY_COMPANY, isCompanySettings } from "../company/domain/company-form.ts";
import type { CompanySettings } from "../company/types.ts";
import { AGT_ORIGIN_REJECTED, seriesFor } from "./domain/lifecycle.ts";
import { getDocumentType } from "../invoicing/config/document-types.ts";
import type { AgtIssueEnvironment } from "../agt/emission/issue-mode.ts";
import { AgtIssueRefused, agtColumnsIfConvertible, allocateIssueNumber, type AgtIssueNumber } from "../agt/emission/issue-number.ts";
import { assignAgtNumber, assignNumber, documentChangeErrors, followRenumber, issuanceTotalsFor, requiredDocumentPermission, withServerHistory } from "./domain/persistence.ts";
import { companyIssueErrors } from "./domain/snapshot.ts";
import { isStoredDocument, type StoredDocument } from "./stored.ts";
import { archiveOriginalPdf, hasArchivablePdf } from "./pdf/archive.ts";
import { closedReason, QUOTA_REACHED, type Entitlements } from "../subscriptions/domain/entitlements.ts";
import { countsTowardQuota, quotaMonth } from "../subscriptions/domain/quota.ts";
import { consumeDocumentQuota } from "../subscriptions/store.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;
export type TenantTx = Parameters<Parameters<TenantClient["$transaction"]>[0]>[0];

export type DocumentWriter = {
  tenantId: string;
  /** Quem tem a sessão: autor dos eventos novos do histórico e de quem emite o PDF original. */
  userId: string;
  userName: string;
  can: (resource: "invoice" | "payment", action: Action<"invoice"> | Action<"payment">) => boolean;
  /** Subscrição da empresa, lida no servidor antes da transacção (estado, limites e acessos). */
  entitlements: Entitlements;
  /**
   * Emissão fiscal aberta com número da AGT (só homologação e só as empresas do ensaio, `agt/emission/issue-mode.ts`).
   * Sem ele, a emissão fiscal continua bloqueada (`FISCAL_ISSUE_BLOCKED`).
   */
  agtIssue?: AgtIssueEnvironment | null;
};

/** Recusa com uma frase para a pessoa (regra de domínio ou permissão). */
export class Refused extends Error {
  override name = "Refused";
}

export function documentColumns(doc: StoredDocument) {
  return {
    type: doc.type,
    status: doc.status,
    series: doc.series,
    sequence: doc.sequence,
    number: doc.number,
    issuedAt: doc.issuedAt ? new Date(doc.issuedAt) : null,
    // F7: espelha `draft.correction.documentId` (o trigger `document_guard` confere os dois).
    agtCorrectsDocumentId: doc.draft.correction?.documentId ?? null,
    data: doc as unknown as Prisma.InputJsonValue,
  };
}

/**
 * Grava um documento com as regras de domínio. Na emissão, o número é atribuído aqui, lido sob bloqueio:
 * devolve o documento tal como ficou gravado (o número pode ser outro do que o browser calculou).
 */
export async function writeDocument(tx: TenantTx, ctx: DocumentWriter, input: StoredDocument, today: string): Promise<StoredDocument> {
  // Conta pausada (D-20): nenhum documento muda, nem rascunhos, emissões, anulações ou pagamentos.
  const paused = closedReason(ctx.entitlements);
  if (paused) throw new Refused(paused);
  const row = await tx.document.findFirst({ where: { id: input.id } });
  const before = row && isStoredDocument(row.data) ? row.data : undefined;
  let doc = withServerHistory(before, input, ctx.userName);
  const need = requiredDocumentPermission(before, doc);
  if (!ctx.can(need.resource, need.action)) throw new Refused(NOT_ALLOWED);
  await assertAgtCorrectionRules(tx, ctx, before, doc);

  let seriesDocs: StoredDocument[] = [];
  let companyErrors: string[] = [];
  let agt: AgtIssueNumber | undefined;
  if (before?.status === "draft" && doc.status === "issued") {
    const profile = await tx.companyProfile.findFirst();
    const company: CompanySettings = profile && isCompanySettings(profile.data) ? profile.data : EMPTY_COMPANY;
    companyErrors = companyIssueErrors({ ...EMPTY_COMPANY, ...company, documents: { ...EMPTY_COMPANY.documents, ...company.documents } });
    if (ctx.agtIssue && !getDocumentType(doc.type).nonFiscal) {
      // Homologação da AGT: o número é o seguinte da série da AGT, lido sob o bloqueio da série.
      try {
        agt = await allocateIssueNumber(tx, {
          tenantId: ctx.tenantId,
          taxRegistrationNumber: company.taxId,
          internalType: doc.type,
          documentDate: doc.draft.issueDate,
          environment: ctx.agtIssue,
        });
      } catch (error) {
        if (error instanceof AgtIssueRefused) throw new Refused(error.message);
        throw error;
      }
      seriesDocs = (await tx.document.findMany({ where: { series: agt.series } })).map((r) => r.data).filter(isStoredDocument);
      doc = assignAgtNumber(doc, agt);
    } else {
      const series = seriesFor(doc.type, doc.draft.issueDate);
      // Uma emissão de cada vez por empresa e série: o número seguinte só se lê depois do bloqueio.
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}:${series}`}))`;
      seriesDocs = (await tx.document.findMany({ where: { series } })).map((r) => r.data).filter(isStoredDocument);
      doc = assignNumber(doc, seriesDocs);
    }
  }
  const errors = documentChangeErrors(before, doc, { seriesDocs, today, companyErrors, agt });
  if (errors.length) throw new Refused(errors[0]);
  if (before?.status === "draft" && doc.status === "issued") {
    // Os totais congelados são os do servidor (Fiscal Engine), nunca os que o browser enviou.
    const frozen = issuanceTotalsFor(doc);
    if (!frozen.ok) throw new Refused(frozen.error);
    doc = { ...doc, totals: frozen.totals };
    // Quota do mês (D-03), na mesma transacção: se a gravação falhar a seguir, o lugar volta.
    if (countsTowardQuota(doc.type)) {
      const limit = ctx.entitlements.limits.documentsPerMonth;
      if (!(await consumeDocumentQuota(tx, ctx.tenantId, quotaMonth(today), limit))) throw new Refused(QUOTA_REACHED(limit));
    }
  }

  let columns: ReturnType<typeof documentColumns> & Partial<Awaited<ReturnType<typeof agtColumnsIfConvertible>>> = documentColumns(doc);
  if (agt) {
    // Antes de gravar: o documento tem de sair para a AGT tal como ficou; se não sair, nada fica gravado.
    try {
      columns = { ...columns, ...(await agtColumnsIfConvertible(tx, doc, agt)) };
    } catch (error) {
      if (error instanceof AgtIssueRefused) throw new Refused(error.message);
      throw error;
    }
  }
  if (row) await tx.document.updateMany({ where: { id: doc.id }, data: columns });
  else await tx.document.create({ data: { tenantId: ctx.tenantId, id: doc.id, ...columns } });
  // O PDF original nasce na emissão, na mesma transacção: sem ele, a emissão não fica gravada.
  if (before?.status === "draft" && doc.status === "issued" && hasArchivablePdf(doc)) {
    await archiveOriginalPdf(tx, ctx.tenantId, doc, ctx.userId);
  }
  return doc;
}

/**
 * Regras da AGT sobre documentos rejeitados, enquanto o documento é rascunho e na emissão (F7, decisões do
 * responsável de 08/12/2026). A base confirma a correcção outra vez (trigger `document_guard`).
 * - D1: corrigir um rejeitado é só para quem pode criar notas de crédito (proprietário e administrador).
 * - D3: nota de crédito ou de débito sobre um documento rejeitado fica recusada até à resposta da AGT (P-AGT-19).
 */
async function assertAgtCorrectionRules(tx: TenantTx, ctx: DocumentWriter, before: StoredDocument | undefined, doc: StoredDocument) {
  const editable = !before || before.status === "draft";
  if (!editable) return;
  if (doc.draft.correction && !ctx.can("invoice", "credit_note")) throw new Refused(NOT_ALLOWED);
  const originId = doc.draft.origin?.documentId;
  if (originId && (doc.type === "credit_note" || doc.type === "debit_note")) {
    const origin = await tx.document.findFirst({ where: { id: originId }, select: { agtState: true } });
    if (origin?.agtState === "rejected") throw new Refused(AGT_ORIGIN_REJECTED);
  }
}

/** Grava vários documentos na mesma transacção; os ligados acompanham um número reatribuído. */
export async function writeDocuments(tx: TenantTx, ctx: DocumentWriter, docs: readonly StoredDocument[], today: string): Promise<StoredDocument[]> {
  const saved: StoredDocument[] = [];
  const renamed: { id: string; from: string; to: string; at: string }[] = [];
  for (const input of docs) {
    const doc = await writeDocument(tx, ctx, renamed.reduce(followRenumber, input), today);
    if (input.number && doc.number && input.number !== doc.number) {
      renamed.push({ id: doc.id, from: input.number, to: doc.number, at: doc.issuedAt ?? doc.updatedAt });
    }
    saved.push(doc);
  }
  return saved;
}
