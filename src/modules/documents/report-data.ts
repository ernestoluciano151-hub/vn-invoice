import type { scopedToTenant } from "../tenancy/tenant-client.ts";
import { isStoredDocument, type StoredDocument } from "./stored.ts";

/**
 * Documentos numerados da empresa (emitidos e anulados), para os relatórios. Os rascunhos nunca entram.
 * Recebe o cliente preso à empresa activa (tenantDb / tenantAction), nunca o cliente global.
 */
export async function loadReportDocuments(db: ReturnType<typeof scopedToTenant>): Promise<StoredDocument[]> {
  const rows = await db.document.findMany({ where: { status: { in: ["issued", "cancelled"] } }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => r.data).filter(isStoredDocument);
}
