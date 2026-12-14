/**
 * Arquivo dos PDFs originais (tabela `document_pdf`, infraestrutura). Recebe sempre o cliente preso à
 * empresa activa. O original guarda-se uma vez, na emissão; a base recusa substituí-lo, alterá-lo ou
 * apagá-lo e confirma o SHA-256. Na leitura, o SHA-256 volta a ser conferido antes de entregar.
 */
import type { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { databaseErrorCode } from "../../../lib/server/database-error.ts";
import { documentTaxRates } from "../../invoicing/config/document-tax-rates.ts";
import type { AuditAction } from "../../audit/domain/audit-entry.ts";
import { isStoredDocument, type StoredDocument } from "../stored.ts";
import { agtQrMarks } from "../../agt/mapping/qr-code.ts";
import { PDF_MIME_TYPE, renderDocumentPdf, renderReceiptPdf, sha256Hex, type RenderedPdf } from "./render.ts";
import type { FiscalMarks } from "./template.ts";
import { paidDocumentIds, receiptPdfData } from "./receipt-data.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;
type TenantTx = Parameters<Parameters<TenantClient["$transaction"]>[0]>[0];
type Db = TenantClient | TenantTx;

export type ArchivedPdf = {
  id: string;
  documentId: string;
  content: Buffer;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  templateVersion: string;
  issuedAt: Date;
  createdAt: Date;
};

/** O ficheiro guardado já não corresponde ao SHA-256 registado. */
export class PdfIntegrityError extends Error {
  override name = "PdfIntegrityError";
}

/** Só documentos emitidos (ou anulados depois de emitidos), com o que ficou congelado na emissão, têm original. */
export function hasArchivablePdf(doc: StoredDocument): boolean {
  return doc.status !== "draft" && Boolean(doc.totals && doc.company && doc.number && doc.issuedAt);
}

/** Os documentos pagos por um recibo, lidos da empresa activa (são emitidos, logo já não mudam). */
export async function paidDocuments(db: Db, receipt: StoredDocument): Promise<StoredDocument[]> {
  const ids = paidDocumentIds(receipt);
  if (!ids.length) return [];
  const rows = await db.document.findMany({ where: { id: { in: ids } } });
  return rows.map((r) => r.data).filter(isStoredDocument);
}

/**
 * QR da AGT de um documento com número da AGT (decisão de 14/12/2026: desde a emissão). O emitente é o NIF que
 * ficou congelado no documento, o mesmo com que a série da AGT foi escolhida.
 */
export async function agtFiscalMarks(doc: StoredDocument, agtDocumentNo: string | null | undefined): Promise<FiscalMarks | undefined> {
  if (!agtDocumentNo) return undefined;
  return agtQrMarks(doc.company?.taxId ?? "", agtDocumentNo);
}

/** Desenha o original a partir do que ficou congelado na emissão e guarda-o. */
export async function archiveOriginalPdf(db: Db, tenantId: string, doc: StoredDocument, createdBy: string | null): Promise<ArchivedPdf> {
  if (!hasArchivablePdf(doc)) throw new Error("Este documento não tem PDF original.");
  const issuedAt = doc.issuedAt!;
  // O número da AGT já está gravado na linha (a emissão grava-a antes de arquivar, na mesma transacção).
  const agtRow = await db.document.findFirst({ where: { id: doc.id }, select: { agtDocumentNo: true } });
  const fiscalMarks = await agtFiscalMarks(doc, agtRow?.agtDocumentNo);
  // O original é o do momento da emissão, mesmo que o documento venha a ser anulado depois.
  const pdf: RenderedPdf =
    doc.type === "receipt"
      ? await renderReceiptPdf({ ...receiptPdfData(doc, await paidDocuments(db, doc), doc.company!, "issued"), issuedAt, fiscalMarks })
      : await renderDocumentPdf({
          type: doc.type,
          number: doc.number,
          state: "issued",
          company: doc.company!,
          draft: doc.draft,
          totals: doc.totals!,
          rates: documentTaxRates(doc.draft.issueDate, doc.draft.issueDate),
          issuedAt,
          fiscalMarks,
        });
  const row = await db.documentPdf.create({
    data: {
      tenantId,
      documentId: doc.id,
      content: new Uint8Array(pdf.content),
      sha256: pdf.sha256,
      sizeBytes: pdf.sizeBytes,
      mimeType: PDF_MIME_TYPE,
      templateVersion: pdf.templateVersion,
      issuedAt: new Date(issuedAt),
      createdBy,
    },
  });
  const action: AuditAction = "document.pdf_archived";
  const agtQr = fiscalMarks ? { agtQr: true, agtQrLogo: Boolean(fiscalMarks.agtQrLogoDataUrl) } : {};
  await db.auditLog.create({
    data: {
      tenantId,
      action,
      actorId: createdBy,
      targetType: "document",
      targetId: doc.id,
      metadata: { number: doc.number, sha256: pdf.sha256, sizeBytes: pdf.sizeBytes, templateVersion: pdf.templateVersion, ...agtQr },
    },
  });
  return { ...row, content: pdf.content };
}

/** Lê o original e confirma que os bytes ainda dão o SHA-256 registado. */
export async function readArchivedPdf(db: Db, documentId: string): Promise<ArchivedPdf | null> {
  const row = await db.documentPdf.findFirst({ where: { documentId } });
  if (!row) return null;
  const content = Buffer.from(row.content);
  if (content.length !== row.sizeBytes || sha256Hex(content) !== row.sha256) {
    throw new PdfIntegrityError(`O PDF original de ${documentId} não corresponde ao SHA-256 registado.`);
  }
  return { ...row, content };
}

/**
 * O original de um documento emitido. Os emitidos antes de o arquivo existir ficam arquivados agora, a
 * partir do que ficou congelado na emissão; com dois pedidos ao mesmo tempo, fica o primeiro.
 */
export async function ensureOriginalPdf(
  db: TenantClient,
  tenantId: string,
  doc: StoredDocument,
  userId: string,
): Promise<{ pdf: ArchivedPdf; archivedNow: boolean }> {
  const existing = await readArchivedPdf(db, doc.id);
  if (existing) return { pdf: existing, archivedNow: false };
  try {
    return { pdf: await db.$transaction((tx) => archiveOriginalPdf(tx, tenantId, doc, userId)), archivedNow: true };
  } catch (error) {
    if (databaseErrorCode(error) !== "23505") throw error;
    const first = await readArchivedPdf(db, doc.id);
    if (!first) throw error;
    return { pdf: first, archivedNow: false };
  }
}
