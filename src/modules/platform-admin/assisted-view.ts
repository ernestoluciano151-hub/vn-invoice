import { prisma } from "@/lib/server/prisma";
import { isStoredDocument, type StoredDocument } from "@/modules/documents/stored";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { activeGrant } from "@/modules/support/assisted-access-store";

/**
 * Acesso assistido no backoffice (D-07, doc. 03 §5): só com a autorização activa da empresa, só leitura, e
 * cada abertura fica na auditoria (a empresa vê-a nas Configurações). Os totais mostrados são os congelados na
 * emissão; nada é recalculado aqui (o cálculo é do Fiscal Engine).
 */
export async function assistedGrant(tenantId: string, now = new Date()) {
  const grant = await activeGrant(prisma, tenantId, now);
  return grant ? { id: grant.id, expiresAt: grant.expiresAt.toISOString() } : null;
}

const STATUS_LABELS: Record<string, string> = { draft: "Rascunho", issued: "Emitido", cancelled: "Anulado" };
export const assistedStatusLabel = (status: string) => STATUS_LABELS[status] ?? status;

function summary(doc: StoredDocument) {
  return {
    id: doc.id,
    type: getDocumentType(doc.type).label,
    number: doc.number,
    status: doc.status,
    issueDate: doc.draft.issueDate,
    customer: doc.draft.customer?.name ?? null,
    total: doc.totals?.total ?? null,
    currency: doc.draft.currency,
  };
}

export async function assistedDocuments(tenantId: string) {
  const rows = await prisma.document.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 200, select: { data: true } });
  return rows.map((r) => r.data).filter(isStoredDocument).map(summary);
}

export async function assistedDocument(tenantId: string, id: string) {
  if (!id || id.length > 100) return null;
  const row = await prisma.document.findFirst({ where: { tenantId, id }, select: { data: true } });
  if (!row || !isStoredDocument(row.data)) return null;
  const doc = row.data;
  return {
    ...summary(doc),
    dueDate: doc.draft.dueDate,
    notes: doc.draft.notes,
    customerTaxId: doc.draft.customer?.taxId ?? null,
    lines: doc.draft.lines.map((l) => ({ key: l.key, code: l.code, description: l.description, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent })),
    totals: doc.totals ? { netTotal: doc.totals.netTotal, discountTotal: doc.totals.discountTotal, taxTotal: doc.totals.taxTotal, total: doc.totals.total } : null,
    cancellation: doc.cancellation ?? null,
  };
}
