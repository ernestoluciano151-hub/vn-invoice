import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import { PAUSED_PAGE, tenantAction } from "@/lib/server/tenant-action";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { isCompanySettings, EMPTY_COMPANY } from "@/modules/company/domain/company-form";
import { companySnapshot } from "@/modules/documents/domain/snapshot";
import { PdfIntegrityError, ensureOriginalPdf, hasArchivablePdf, paidDocuments, type ArchivedPdf } from "@/modules/documents/pdf/archive";
import { PDF_MIME_TYPE, pdfFileName, renderDocumentPdf, renderReceiptPdf } from "@/modules/documents/pdf/render";
import { receiptPdfData } from "@/modules/documents/pdf/receipt-data";
import { isStoredDocument } from "@/modules/documents/stored";
import { auth } from "@/modules/identity/auth";
import { documentTaxRates } from "@/modules/invoicing/config/document-tax-rates";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { calculateDocument } from "@/modules/invoicing/domain/calculate";
import { toLineInput } from "@/modules/invoicing/domain/validate";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

/**
 * PDF de um documento da empresa activa (permissão `invoice:download`).
 * Emitido ou anulado: entrega o original guardado na emissão, com o SHA-256 conferido. Os emitidos antes
 * do arquivo existir ficam arquivados no primeiro pedido. Rascunho: desenhado na hora, com a marca
 * «sem valor fiscal», e nunca guardado. Cada entrega fica na auditoria.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await tenantAction("invoice", "download");
  // Conta pausada: em vez de um erro, a página com o estado da conta e o caminho para pagar.
  if (!guard.ok) return guard.paused ? Response.redirect(new URL(PAUSED_PAGE, request.url), 303) : plain(guard.error, 403);
  const { db, tenantId, userId } = guard.value;

  const row = await db.document.findFirst({ where: { id } });
  const doc = row && isStoredDocument(row.data) ? row.data : null;
  if (!doc) return plain("Documento não encontrado.", 404);

  const ip = hashIp(getIP(await headers(), auth.options), auditHashKey());
  const fileName = pdfFileName(getDocumentType(doc.type).label, doc.number);

  if (doc.status === "draft") {
    const today = todayInLuanda();
    const rates = documentTaxRates(doc.draft.issueDate, today);
    const profile = await db.companyProfile.findFirst();
    const company = profile && isCompanySettings(profile.data) ? profile.data : EMPTY_COMPANY;
    const pdf =
      doc.type === "receipt"
        ? await renderReceiptPdf(receiptPdfData(doc, await paidDocuments(db, doc), companySnapshot(company), "draft"))
        : await renderDocumentPdf({
            type: doc.type,
            number: null,
            state: "draft",
            company: companySnapshot(company),
            draft: doc.draft,
            totals: calculateDocument(doc.draft.lines.map(toLineInput), rates),
            rates,
          });
    await recordAudit({ action: "document.pdf_downloaded", tenantId, actorId: userId, targetType: "document", targetId: id, metadata: { state: "draft" }, ip });
    return pdfResponse(pdf.content, pdf.sha256, fileName);
  }

  if (!hasArchivablePdf(doc)) return plain("Este documento não tem PDF.", 409);
  let archived: ArchivedPdf;
  let late: boolean;
  try {
    ({ pdf: archived, archivedNow: late } = await ensureOriginalPdf(db, tenantId, doc, userId));
  } catch (error) {
    if (error instanceof PdfIntegrityError) {
      await recordAudit({ action: "document.pdf_integrity_failed", tenantId, actorId: userId, targetType: "document", targetId: id, ip });
      console.error(`[pdf] ${error.message}`);
      return plain("O PDF guardado deste documento não passou a verificação de integridade. A equipa foi avisada.", 500);
    }
    throw error;
  }

  await recordAudit({
    action: "document.pdf_downloaded",
    tenantId,
    actorId: userId,
    targetType: "document",
    targetId: id,
    metadata: { number: doc.number, sha256: archived.sha256, templateVersion: archived.templateVersion, archivedNow: late },
    ip,
  });
  return pdfResponse(archived.content, archived.sha256, fileName);
}

function pdfResponse(content: Buffer, sha256: string, fileName: string) {
  return new Response(new Uint8Array(content), {
    headers: {
      "Content-Type": PDF_MIME_TYPE,
      "Content-Length": String(content.length),
      "Content-Disposition": `inline; filename="${fileName}"`,
      // RFC 9530: quem descarrega pode confirmar o ficheiro com o SHA-256 guardado.
      "Repr-Digest": `sha-256=:${Buffer.from(sha256, "hex").toString("base64")}:`,
      "X-Document-SHA256": sha256,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function plain(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
