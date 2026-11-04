import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import { PAUSED_PAGE, tenantAction } from "@/lib/server/tenant-action";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { documentRows, documentRowsCsv, parseRange } from "@/modules/documents/domain/reports";
import { loadReportDocuments } from "@/modules/documents/report-data";
import { auth } from "@/modules/identity/auth";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

/**
 * Lista de documentos do período em CSV (permissão `report:export`). Os valores são os totais congelados
 * na emissão, sem recálculo. Cada exportação fica na auditoria, com o período e o número de linhas.
 */
export async function GET(request: Request) {
  const guard = await tenantAction("report", "export");
  // Conta pausada: em vez de um erro, a página com o estado da conta e o caminho para pagar.
  if (!guard.ok) return guard.paused ? Response.redirect(new URL(PAUSED_PAGE, request.url), 303) : plain(guard.error, 403);
  const { db, tenantId, userId } = guard.value;

  const params = new URL(request.url).searchParams;
  const today = todayInLuanda();
  const parsed = parseRange(params.get("de") ?? undefined, params.get("ate") ?? undefined, today);
  if (!parsed.ok) return plain(parsed.error, 400);
  const { range } = parsed;

  const rows = documentRows(await loadReportDocuments(db), range);
  await recordAudit({
    action: "report.exported",
    tenantId,
    actorId: userId,
    targetType: "report",
    targetId: "documents",
    metadata: { from: range.from, to: range.to, rows: rows.length, format: "csv" },
    ip: hashIp(getIP(await headers(), auth.options), auditHashKey()),
  });

  return new Response(documentRowsCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="documentos-${range.from}-a-${range.to}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function plain(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
