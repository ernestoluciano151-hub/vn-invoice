import { FileText, Gem, Users } from "lucide-react";
import type { ReactNode } from "react";
import { GlassCard, GlassPanel, SectionHeader } from "@/components/ui/glass-card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { cn } from "@/lib/cn";
import type { SubscriptionStatus } from "@/modules/subscriptions/domain/status";

export type SubscriptionSummaryView = {
  status: SubscriptionStatus;
  /** Nome do plano do contrato em vigor; nulo durante o trial. */
  planName: string | null;
  trialPlanName: string;
  /** Fim do trial ou do período pago (ISO). */
  endsAt: string;
  documents: { used: number; limit: number };
  users: { used: number; limit: number };
};

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Luanda" });

const BADGE: Record<SubscriptionStatus, { tone: StatusTone; label: string }> = {
  trialing: { tone: "info", label: "Período de experiência" },
  active: { tone: "success", label: "Activa" },
  past_due: { tone: "warning", label: "Pagamento em atraso" },
  expired: { tone: "danger", label: "Pausada" },
  suspended: { tone: "danger", label: "Suspensa" },
  cancelled: { tone: "neutral", label: "Não renova" },
};

function description(v: SubscriptionSummaryView): string {
  const date = DATE.format(new Date(v.endsAt));
  switch (v.status) {
    case "trialing":
      return `Experimente tudo até ${date}, com os limites do plano ${v.trialPlanName}.`;
    case "active":
      return `Plano ${v.planName ?? ""} pago até ${date}.`;
    case "past_due":
      return `O período pago terminou a ${date}. Renove nos próximos dias para a conta não pausar.`;
    case "cancelled":
      return `Plano ${v.planName ?? ""} disponível até ${date}, sem renovação.`;
    case "expired":
      return v.planName
        ? `A subscrição terminou a ${date} e a conta está pausada até regularizar. Os dados ficam guardados, mas nada se pode usar até renovar o plano.`
        : `O período de experiência terminou a ${date} e a conta está pausada até regularizar. Os dados ficam guardados, mas nada se pode usar até escolher um plano.`;
    case "suspended":
      return "A conta desta empresa está suspensa. Fale connosco em Ajuda e suporte.";
  }
}

/** Estado real da subscrição da empresa activa: lido no servidor, sem nada calculado no browser. */
export function SubscriptionSummary({ view }: { view: SubscriptionSummaryView }) {
  const badge = BADGE[view.status];
  return (
    <GlassCard className="mb-4 flex flex-col gap-4">
      <SectionHeader
        icon={<Gem className="size-5" />}
        title="A sua subscrição"
        description={description(view)}
        action={<StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Usage icon={<FileText className="size-4" />} label="Documentos este mês" used={view.documents.used} limit={view.documents.limit} />
        <Usage icon={<Users className="size-4" />} label="Utilizadores e convites" used={view.users.used} limit={view.users.limit} />
      </div>
      <p className="text-xs leading-relaxed text-ink-subtle">
        Contam para os documentos do mês as facturas, facturas-recibo, globais, de adiantamento e notas de débito. Notas de crédito, recibos e
        pró-formas não contam. A compra de um plano abre quando os pagamentos por referência no Multicaixa Express ou ATM estiverem
        disponíveis.
      </p>
    </GlassCard>
  );
}

function Usage({ icon, label, used, limit }: { icon: ReactNode; label: string; used: number; limit: number }) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 1;
  const full = used >= limit;
  return (
    <GlassPanel className="flex flex-col gap-2 p-3">
      <span className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
        <span aria-hidden className="text-primary">
          {icon}
        </span>
        {label}
      </span>
      <span className="tabular font-display text-lg font-extrabold text-ink">
        {used} <span className="text-sm font-semibold text-ink-subtle">de {limit}</span>
      </span>
      <span
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        className="h-1.5 overflow-hidden rounded-full bg-slate-200/80"
      >
        <span className={cn("block h-full rounded-full", full ? "bg-warning" : "bg-primary")} style={{ width: `${ratio * 100}%` }} />
      </span>
    </GlassPanel>
  );
}
