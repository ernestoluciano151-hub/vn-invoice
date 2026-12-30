import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { currentPaymentIncident } from "@/lib/server/payments";
import { PAYMENT_STATUS_LABELS, STATUS_LABELS } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { monitoringView, servicesState, type ServiceState } from "@/modules/platform-admin/monitoring-store";

export const metadata: Metadata = { title: "Monitorização" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const SERVICE_TONES: Record<ServiceState["state"], { label: string; tone: "success" | "neutral" | "danger" | "info" }> = {
  on: { label: "Ligado", tone: "success" },
  off: { label: "Desligado", tone: "neutral" },
  invalid: { label: "Com erro", tone: "danger" },
  planned: { label: "Por instalar", tone: "info" },
};
const EMAIL_LABELS: Record<string, string> = { pending: "Na fila", sending: "A enviar", sent: "Enviados", failed: "Falharam" };

export default async function Page() {
  const context = await requirePlatformPermission("monitoring.read");
  const services = servicesState(process.env, await currentPaymentIncident());
  const brevo = services.find((s) => s.name === "Brevo (comercial)") ?? { state: "off" as const };
  const view = await monitoringView();
  const canSeePayments = context.can("payment.read");

  return (
    <>
      <PageHeader
        title="Monitorização"
        description="Estado dos serviços e números agregados, lidos agora da base e da configuração do servidor. Sem dados de clientes nem conteúdo de documentos."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <GlassCard className="lg:col-span-2">
          <h2 className="mb-3 font-display text-base font-bold text-ink">Serviços</h2>
          <ul className="grid gap-3 text-xs sm:grid-cols-2">
            {services.map((s) => (
              <li key={s.name} className="flex items-start justify-between gap-3 rounded-control bg-white/60 px-3 py-2">
                <span>
                  <span className="font-semibold text-ink">{s.name}</span>
                  <span className="block text-ink-muted">{s.detail}</span>
                </span>
                <StatusBadge tone={SERVICE_TONES[s.state].tone}>{SERVICE_TONES[s.state].label}</StatusBadge>
              </li>
            ))}
          </ul>
        </GlassCard>

        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">Fila de email</h2>
          <Tiles items={Object.keys(EMAIL_LABELS).map((k) => [EMAIL_LABELS[k], view.email.byStatus[k] ?? 0])} />
          <p className="mt-3 text-xs text-ink-muted">
            {view.email.oldestPendingMinutes === null
              ? "Nada à espera de envio."
              : `O email mais antigo na fila espera há ${view.email.oldestPendingMinutes} minutos.`}
          </p>
          {view.email.failedToday.length > 0 && (
            <p className="mt-1 text-xs text-warning-ink">
              Falharam nas últimas 24 horas: {view.email.failedToday.map((f) => `${f.kind} (${f.count})`).join(", ")}.
            </p>
          )}
        </GlassCard>

        <GlassCard>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-ink">Brevo (comercial)</h2>
            <StatusBadge tone={SERVICE_TONES[brevo.state].tone}>{SERVICE_TONES[brevo.state].label}</StatusBadge>
          </div>
          <Tiles
            items={[
              ["Na fila", (view.marketing.byStatus.pending ?? 0) + (view.marketing.byStatus.sending ?? 0)],
              ["Tratadas", view.marketing.byStatus.sent ?? 0],
              ["Desistidas", view.marketing.byStatus.failed ?? 0],
              ["Erros em 30 dias", view.marketing.failedLast30Days],
            ]}
          />
          <p className="mt-3 text-xs text-ink-muted">
            Último envio à Brevo: {view.marketing.lastSentAt ? DATE_TIME.format(new Date(view.marketing.lastSentAt)) : "nenhum até hoje"}.
            {view.marketing.lastFailureAt ? ` Último erro: ${DATE_TIME.format(new Date(view.marketing.lastFailureAt))}.` : ""}
          </p>
          {brevo.state !== "on" && (
            <p className="mt-1 text-xs text-ink-muted">
              Enquanto estiver desligada, nada sai para a Brevo. As mudanças de consentimento e de subscrição esperam na fila e o consentimento volta a ser
              conferido antes de cada envio.
            </p>
          )}
        </GlassCard>

        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">Pagamentos</h2>
          <Tiles
            items={[
              ["Por pagar", view.payments.pending],
              ["Para rever", view.payments.discrepancies],
              ["Pagos em 7 dias", view.payments.paidWeek],
              ["Avisos em 24 h", view.payments.webhooksToday],
            ]}
          />
          <p className="mt-3 text-xs text-ink-muted">
            Último aviso da EasyPay: {view.payments.lastWebhookAt ? DATE_TIME.format(new Date(view.payments.lastWebhookAt)) : "nenhum recebido"}.
            {" "}Nos últimos 30 dias:{" "}
            {Object.entries(view.payments.lastMonth).map(([k, v]) => `${PAYMENT_STATUS_LABELS[k] ?? k} ${v}`).join(", ") || "sem tentativas"}.
          </p>
          {canSeePayments && view.payments.discrepancies > 0 && (
            <Link href="/backoffice/pagamentos?estado=discrepancy" className="mt-2 inline-block text-xs font-semibold text-primary hover:underline">
              Ver os pagamentos para rever
            </Link>
          )}
        </GlassCard>

        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">Actividade</h2>
          <Tiles
            items={[
              ["Empresas", view.business.companies],
              ["Novas em 30 dias", view.business.newCompanies],
              ["Documentos emitidos em 30 dias", view.business.documentsMonth],
              ["Pessoas activas em 24 h", view.business.activeUsersToday],
            ]}
          />
          <p className="mt-3 text-xs text-ink-muted">
            Subscrições:{" "}
            {Object.entries(view.business.subscriptions).map(([k, v]) => `${STATUS_LABELS[k] ?? k} ${v}`).join(", ") || "nenhuma"}.
          </p>
        </GlassCard>

        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">Tarefas e segurança</h2>
          <Facts>
            <Fact label="Último aviso de subscrição enviado">{view.lastSubscriptionNoticeAt ? DATE_TIME.format(new Date(view.lastSubscriptionNoticeAt)) : "Nenhum"}</Fact>
            <Fact label="Entradas falhadas da equipa em 24 h">{view.security.staffFailuresToday}</Fact>
          </Facts>
          <p className="mt-3 text-[11px] text-ink-subtle">
            As tarefas de fundo ainda não guardam um registo de cada volta. Até haver observabilidade (Fase 8), os sinais de vida são a fila de email a esvaziar,
            os avisos de subscrição e as reconsultas nos pagamentos.
          </p>
        </GlassCard>
      </div>
    </>
  );
}

function Tiles({ items }: { items: [string, number][] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-control bg-white/60 px-3 py-2">
          <p className="text-[11px] text-ink-subtle">{label}</p>
          <p className="font-display text-lg font-bold text-ink">{value}</p>
        </div>
      ))}
    </div>
  );
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-xs">{children}</dl>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-subtle">{label}</dt>
      <dd className="font-semibold text-ink">{children}</dd>
    </>
  );
}
