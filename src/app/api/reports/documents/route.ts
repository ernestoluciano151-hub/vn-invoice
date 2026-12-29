import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import { PAUSED_PAGE, tenantAction } from "@/lib/server/tenant-action";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { buildDocumentsExport, serializeExport } from "@/modules/documents/domain/export-json";
import { documentRows, documentRowsCsv, parseRange } from "@/modules/documents/domain/reports";
import { MAX_EXPORT_DOCUMENTS, exportCompany, loadPeriodExport } from "@/modules/documents/export-data";
import { loadReportDocuments } from "@/modules/documents/report-data";
import { auth } from "@/modules/identity/auth";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

/**
 * Documentos do período (permissão `report:export`): a lista em CSV ou, com `formato=json`, os documentos
 * completos em JSON. Os valores são os congelados na emissão, sem recálculo. Cada exportação fica na
 * auditoria, com o período, o formato e o número de documentos.
 */
export async function GET(request: Request) {
  const guard = await tenantAction("report", "export");
  // Conta pausada: em vez de um erro, a página com o estado da conta e o caminho para pagar.
  if (!guard.ok) return guard.paused ? Response.redirect(new URL(PAUSED_PAGE, request.url), 303) : plain(guard.error, 403);
  const { db, tenantId, userId } = guard.value;

  const params = new URL(request.url).searchParams;
  const format = params.get("formato") ?? "csv";
  if (format !== "csv" && format !== "json") return plain("Formato desconhecido. Use csv ou json.", 400);
  const today = todayInLuanda();
  const parsed = parseRange(params.get("de") ?? undefined, params.get("ate") ?? undefined, today);
  if (!parsed.ok) return plain(parsed.error, 400);
  const { range } = parsed;

  let body: string;
  let count: number;
  if (format === "json") {
    const loaded = await loadPeriodExport(db, range);
    if (!loaded.ok) {
      const max = MAX_EXPORT_DOCUMENTS.toLocaleString("pt-PT");
      return plain(`O período tem mais de ${max} documentos. Escolha um período mais curto e exporte por partes.`, 413);
    }
    const file = buildDocumentsExport(loaded.documents, { company: await exportCompany(db), period: range, exportedAt: new Date().toISOString() });
    body = serializeExport(file);
    count = file.documentCount;
  } else {
    const rows = documentRows(await loadReportDocuments(db), range);
    body = documentRowsCsv(rows);
    count = rows.length;
  }
  await recordAudit({
    action: "report.exported",
    tenantId,
    actorId: userId,
    targetType: "report",
    targetId: "documents",
    metadata: { from: range.from, to: range.to, rows: count, format },
    ip: hashIp(getIP(await headers(), auth.options), auditHashKey()),
  });

  return new Response(body, {
    headers: {
      "Content-Type": format === "json" ? "application/json; charset=utf-8" : "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="documentos-${range.from}-a-${range.to}.${format}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function plain(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
