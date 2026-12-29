import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import { PAUSED_PAGE, tenantAction } from "@/lib/server/tenant-action";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { buildDocumentsExport, serializeExport } from "@/modules/documents/domain/export-json";
import { exportCompany, loadDocumentExport } from "@/modules/documents/export-data";
import { documentFileName } from "@/modules/documents/pdf/render";
import { auth } from "@/modules/identity/auth";

/**
 * Um documento emitido ou anulado da empresa activa em JSON (permissão `invoice:download`, a do PDF), no mesmo
 * formato da exportação do período. Um rascunho não se exporta. Cada entrega fica na auditoria.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await tenantAction("invoice", "download");
  // Conta pausada: em vez de um erro, a página com o estado da conta e o caminho para pagar.
  if (!guard.ok) return guard.paused ? Response.redirect(new URL(PAUSED_PAGE, request.url), 303) : plain(guard.error, 403);
  const { db, tenantId, userId } = guard.value;

  const document = await loadDocumentExport(db, id);
  if (!document) return plain("Documento não encontrado ou ainda em rascunho.", 404);

  const file = buildDocumentsExport([document], { company: await exportCompany(db), period: null, exportedAt: new Date().toISOString() });
  await recordAudit({
    action: "document.json_downloaded",
    tenantId,
    actorId: userId,
    targetType: "document",
    targetId: id,
    metadata: { number: document.number, formatVersion: file.formatVersion },
    ip: hashIp(getIP(await headers(), auth.options), auditHashKey()),
  });
  return new Response(serializeExport(file), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${documentFileName(document.typeLabel, document.number, "json")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function plain(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
