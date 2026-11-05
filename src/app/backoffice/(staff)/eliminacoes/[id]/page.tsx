import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeletionNoteForm } from "@/components/backoffice/deletion-note";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { deletionRequestFile } from "@/modules/platform-admin/deletions-view";
import { STATUS_LABELS, STATUS_TONES } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Pedido de eliminação" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const moment = (iso: string) => DATE_TIME.format(new Date(iso));

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const context = await requirePlatformPermission("deletion.read");
  const { id } = await params;
  const file = await deletionRequestFile(id);
  if (!file) notFound();

  return (
    <>
      <PageHeader
        title={`Pedido de ${file.tenantName}`}
        description={
          <>
            <Link href="/backoffice/eliminacoes" className="text-slate-300 hover:underline">
              Pedidos de eliminação
            </Link>{" "}
            · feito a {moment(file.createdAt)}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">O pedido</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
            <dt className="text-ink-subtle">Estado</dt>
            <dd>{file.status === "pending" ? <StatusBadge tone="warning">Por tratar</StatusBadge> : <StatusBadge tone="neutral">Cancelado pelo cliente</StatusBadge>}</dd>
            <dt className="text-ink-subtle">Pedido por</dt>
            <dd className="font-semibold text-ink">{file.requestedBy}</dd>
            <dt className="text-ink-subtle">Motivo</dt>
            <dd className="whitespace-pre-wrap font-semibold text-ink">{file.reason ?? "Não indicou"}</dd>
            {file.closedAt && (
              <>
                <dt className="text-ink-subtle">Cancelado</dt>
                <dd className="font-semibold text-ink">
                  {moment(file.closedAt)}
                  {file.closedBy ? ` por ${file.closedBy}` : ""}
                </dd>
              </>
            )}
            <dt className="text-ink-subtle">Subscrição</dt>
            <dd>
              {file.subscriptionStatus ? <StatusBadge tone={STATUS_TONES[file.subscriptionStatus] ?? "neutral"}>{STATUS_LABELS[file.subscriptionStatus] ?? file.subscriptionStatus}</StatusBadge> : "Sem subscrição"}
            </dd>
            <dt className="text-ink-subtle">Outros pedidos</dt>
            <dd className="font-semibold text-ink">{file.otherRequests}</dd>
          </dl>
          {context.can("company.read") && (
            <Link href={`/backoffice/empresas/${file.tenantId}`} className="mt-4 inline-block text-xs font-semibold text-primary hover:underline">
              Abrir a ficha da empresa
            </Link>
          )}
        </GlassCard>

        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">O que acontece a seguir</h2>
          <p className="text-xs leading-relaxed text-ink-muted">
            Por agora o pedido fica só registado. A eliminação precisa de um procedimento aprovado e dos prazos de conservação confirmados pelo jurista (J-04).
            Mesmo depois, as facturas, os recibos e os registos que a lei manda guardar não se apagam. Use as notas para registar os contactos com o cliente.
          </p>
        </GlassCard>

        <GlassCard className="lg:col-span-2">
          <h2 className="mb-3 font-display text-base font-bold text-ink">Notas internas</h2>
          {context.can("deletion.notes") && <DeletionNoteForm requestId={file.id} />}
          <ul className="mt-4 flex flex-col gap-3 text-xs">
            {file.notes.map((n) => (
              <li key={n.id} className="rounded-control bg-white/60 px-3 py-2">
                <p className="whitespace-pre-wrap text-ink">{n.body}</p>
                <p className="mt-1 text-ink-subtle">
                  {n.author} · {moment(n.createdAt)}
                </p>
              </li>
            ))}
            {!file.notes.length && <li className="text-ink-subtle">Ainda sem notas.</li>}
          </ul>
        </GlassCard>
      </div>
    </>
  );
}
