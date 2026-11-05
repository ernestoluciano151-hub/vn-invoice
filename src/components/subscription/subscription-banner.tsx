import { AlertTriangle, CalendarClock } from "lucide-react";
import { GlassLinkButton } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { Banner } from "@/modules/subscriptions/domain/entitlements";
import { SUBSCRIPTION_EXPIRED, SUBSCRIPTION_SUSPENDED } from "@/modules/subscriptions/domain/messages";

const TONE: Record<Banner["tone"], string> = {
  info: "border-blue-200 bg-blue-50/85 text-blue-800",
  warning: "border-amber-200 bg-amber-50/85 text-warning-ink",
  danger: "border-red-200 bg-red-50/85 text-danger-ink",
};

function text(b: Banner): string {
  switch (b.kind) {
    case "trial_ending":
      return b.days <= 1
        ? "O seu período de experiência termina dentro de 1 dia. Escolha um plano para a conta não pausar."
        : `Faltam ${b.days} dias do seu período de experiência. Escolha um plano para a conta não pausar.`;
    case "renewal_due":
      return b.days <= 1
        ? "A sua subscrição termina dentro de 1 dia. Renove hoje para a conta não pausar."
        : `A sua subscrição termina dentro de ${b.days} dias. Renove a tempo para a conta não pausar.`;
    case "past_due":
      return b.days <= 1
        ? "O período pago terminou e a conta pausa dentro de 1 dia. Renove a subscrição para continuar."
        : `O período pago terminou. Tem ${b.days} dias para renovar antes de a conta pausar.`;
    case "expired":
      return SUBSCRIPTION_EXPIRED;
    case "suspended":
      return SUBSCRIPTION_SUSPENDED;
  }
}

/** Faixa do topo da app quando a subscrição pede atenção (dados lidos no servidor). */
export function SubscriptionBanner({ banner }: { banner: Banner }) {
  const Icon = banner.tone === "danger" ? AlertTriangle : CalendarClock;
  return (
    <div role={banner.tone === "danger" ? "alert" : "status"} className={cn("mb-3 flex flex-wrap items-center gap-3 rounded-control border px-4 py-3 text-xs sm:text-[13px]", TONE[banner.tone])}>
      <Icon aria-hidden className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 font-semibold leading-relaxed">{text(banner)}</p>
      {banner.kind !== "suspended" && (
        <GlassLinkButton href="/app/subscription" size="sm" variant="glass">
          Ver planos
        </GlassLinkButton>
      )}
    </div>
  );
}
