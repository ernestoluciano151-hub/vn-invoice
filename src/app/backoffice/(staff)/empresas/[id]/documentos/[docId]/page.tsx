import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { prisma } from "@/lib/server/prisma";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { recordPlatformAudit } from "@/modules/platform-admin/audit";
import { assistedDocument, assistedGrant, assistedStatusLabel } from "@/modules/platform-admin/assisted-view";
import { platformRequestMeta, requirePlatformPermission } from "@/modules/platform-admin/guards";
import { AssistedClosed } from "../assisted-gate";

export const metadata: Metadata = { title: "Documento da empresa" };

export default async function Page({ params }: { params: Promise<{ id: string; docId: string }> }) {
  const context = await requirePlatformPermission("company.assisted_read");
  const { id, docId: rawDocId } = await params;
  const docId = safeDecode(rawDocId);
  const company = id.length <= 100 ? await prisma.organization.findUnique({ where: { id }, select: { id: true, name: true } }) : null;
  if (!company) notFound();
  const grant = await assistedGrant(company.id);
  if (!grant) {
    return (
      <>
        <PageHeader title={`Documento de ${company.name}`} />
        <AssistedClosed tenantId={company.id} />
      </>
    );
  }
  const doc = await assistedDocument(company.id, docId);
  if (!doc) notFound();
  await recordPlatformAudit({
    action: "company.assisted_document_viewed",
    actorId: context.userId,
    actorRole: context.role,
    tenantId: company.id,
    targetType: "document",
    targetId: doc.id,
    metadata: { number: doc.number, grantId: grant.id },
    ...(await platformRequestMeta()),
  });

  return (
    <>
      <PageHeader
        title={`${doc.type} ${doc.number ?? "(rascunho)"}`}
        description={
          <>
            <Link href={`/backoffice/empresas/${company.id}/documentos`} className="text-slate-300 hover:underline">
              Documentos de {company.name}
            </Link>{" "}
            · só para consulta
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <StatusBadge tone={doc.status === "issued" ? "success" : doc.status === "cancelled" ? "danger" : "neutral"}>{assistedStatusLabel(doc.status)}</StatusBadge>
        <StatusBadge tone="neutral">Data {doc.issueDate || "por indicar"}</StatusBadge>
        <StatusBadge tone="neutral">Vencimento {doc.dueDate || "por indicar"}</StatusBadge>
      </div>
      <GlassCard className="mb-4 text-xs">
        <p className="font-semibold text-ink">{doc.customer ?? "Sem cliente"}</p>
        {doc.customerTaxId && <p className="text-ink-muted">NIF {doc.customerTaxId}</p>}
        {doc.notes && <p className="mt-2 whitespace-pre-wrap text-ink-muted">{doc.notes}</p>}
        {doc.cancellation && <p className="mt-2 font-semibold text-danger-ink">Anulado: {doc.cancellation.reason}</p>}
      </GlassCard>
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Artigo</th>
              <th className="px-4 py-3 font-semibold">Quantidade</th>
              <th className="px-4 py-3 font-semibold">Preço</th>
              <th className="px-4 py-3 font-semibold">Desconto</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l) => (
              <tr key={l.key} className="border-b border-white/40 last:border-0">
                <td className="px-4 py-3 text-ink">
                  {l.code && <span className="text-ink-subtle">{l.code} · </span>}
                  {l.description}
                </td>
                <td className="px-4 py-3 text-ink">
                  {l.quantity} {l.unit}
                </td>
                <td className="px-4 py-3 text-ink">{formatMoney(l.unitPrice)}</td>
                <td className="px-4 py-3 text-ink">{l.discountPercent && l.discountPercent !== "0" ? `${l.discountPercent}%` : "Sem desconto"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </GlassCard>
      <GlassCard className="mt-4 text-xs">
        {doc.totals ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-ink-subtle">Base</dt>
            <dd className="font-semibold text-ink">{formatMoney(doc.totals.netTotal)}</dd>
            <dt className="text-ink-subtle">Descontos</dt>
            <dd className="font-semibold text-ink">{formatMoney(doc.totals.discountTotal)}</dd>
            <dt className="text-ink-subtle">Imposto</dt>
            <dd className="font-semibold text-ink">{formatMoney(doc.totals.taxTotal)}</dd>
            <dt className="text-ink-subtle">Total</dt>
            <dd className="font-semibold text-ink">{formatMoney(doc.totals.total)}</dd>
          </dl>
        ) : (
          <p className="text-ink-subtle">Rascunho: os totais ficam fixos quando o documento é emitido.</p>
        )}
      </GlassCard>
    </>
  );
}

/** Um segmento com «%» solto não se descodifica: fica como veio e simplesmente não encontra documento. */
function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
