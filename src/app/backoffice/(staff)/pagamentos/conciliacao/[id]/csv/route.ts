import { recordPlatformAudit } from "@/modules/platform-admin/audit";
import { platformActor } from "@/modules/platform-admin/guards";
import { reconciliationCsv } from "@/modules/platform-admin/reconciliation-view";

/**
 * Exportação CSV de uma volta da conciliação (doc. 03 §2: o financeiro exporta a conciliação). Fora do endereço
 * do backoffice, sem sessão da equipa ou sem a permissão, responde 404 como as páginas. Fica auditado.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const who = await platformActor("payment.export");
  if (!who.ok) return new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const { id } = await params;
  const file = await reconciliationCsv(id);
  if (!file) return new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "no-store" } });
  await recordPlatformAudit({
    action: "payment.reconciliation_exported",
    actorId: who.value.userId,
    actorRole: who.value.role,
    targetType: "payment_reconciliation_run",
    targetId: id,
    metadata: { day: file.day, rows: file.rows },
    ip: who.value.ip,
    userAgent: who.value.userAgent,
  });
  return new Response(file.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="conciliacao-easypay-${file.day}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
