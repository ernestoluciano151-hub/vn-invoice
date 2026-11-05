import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { prisma } from "@/lib/server/prisma";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { recordPlatformAudit } from "@/modules/platform-admin/audit";
import { assistedDocuments, assistedGrant, assistedStatusLabel } from "@/modules/platform-admin/assisted-view";
import { platformRequestMeta, requirePlatformPermission } from "@/modules/platform-admin/guards";
import { AssistedClosed } from "./assisted-gate";

export const metadata: Metadata = { title: "Documentos da empresa" };

const TIME = new Intl.DateTimeFormat("pt-AO", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const context = await requirePlatformPermission("company.assisted_read");
  const { id } = await params;
  const company = id.length <= 100 ? await prisma.organization.findUnique({ where: { id }, select: { id: true, name: true } }) : null;
  if (!company) notFound();
  const grant = await assistedGrant(company.id);
  const header = (
    <PageHeader
      title={`Documentos de ${company.name}`}
      description={
        <>
          <Link href={`/backoffice/empresas/${company.id}`} className="text-slate-300 hover:underline">
            Ficha da empresa
          </Link>{" "}
          · Acesso assistido, só para consulta{grant ? `, autorizado até às ${TIME.format(new Date(grant.expiresAt))}` : ""}. A empresa vê o que abrir.
        </>
      }
    />
  );
  if (!grant) return <>{header}<AssistedClosed tenantId={company.id} /></>;

  const docs = await assistedDocuments(company.id);
  await recordPlatformAudit({
    action: "company.assisted_documents_viewed",
    actorId: context.userId,
    actorRole: context.role,
    tenantId: company.id,
    targetType: "support_access_grant",
    targetId: grant.id,
    ...(await platformRequestMeta()),
  });

  return (
    <>
      {header}
      <GlassCard className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="text-ink-muted">
            <tr className="border-b border-white/60">
              <th className="px-4 py-3 font-semibold">Documento</th>
              <th className="px-4 py-3 font-semibold">Data</th>
              <th className="px-4 py-3 font-semibold">Cliente</th>
              <th className="px-4 py-3 font-semibold">Total</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id} className="border-b border-white/40 last:border-0">
                <td className="px-4 py-3">
                  <Link href={`/backoffice/empresas/${company.id}/documentos/${encodeURIComponent(d.id)}`} className="font-semibold text-primary hover:underline">
                    {d.type} {d.number ?? "(rascunho)"}
                  </Link>
                </td>
                <td className="px-4 py-3 text-ink">{d.issueDate || "Sem data"}</td>
                <td className="px-4 py-3 text-ink">{d.customer ?? "Sem cliente"}</td>
                <td className="px-4 py-3 text-ink">{d.total ? formatMoney(d.total) : "Por emitir"}</td>
                <td className="px-4 py-3">
                  <StatusBadge tone={d.status === "issued" ? "success" : d.status === "cancelled" ? "danger" : "neutral"}>{assistedStatusLabel(d.status)}</StatusBadge>
                </td>
              </tr>
            ))}
            {!docs.length && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-subtle">
                  Esta empresa ainda não tem documentos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </GlassCard>
    </>
  );
}
