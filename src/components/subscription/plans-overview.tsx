"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Building2, FileText, Gem, Users } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton, GlassLinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/modules/invoicing/domain/money";
import {
  DURATIONS,
  plansForDuration,
  savingsVsQuarterly,
  type CatalogPlan,
  type Duration,
  type PlanCatalog,
} from "@/modules/plans/domain/catalog";

const TAB_LABEL: Record<Duration, string> = {
  MONTHLY: "1 mês",
  QUARTERLY: "3 meses",
  SEMIANNUAL: "6 meses",
  ANNUAL: "12 meses",
};

/** Para quem é cada plano, na voz do cliente. Sem números: os limites vêm do catálogo. */
const PLAN_PITCH: Partial<Record<CatalogPlan["code"], string>> = {
  START: "Comece hoje a passar facturas com aspecto profissional, sem compromisso nem fidelização.",
  ESSENCIAL: "O seu negócio já não cabe num caderno. Tenha clientes, facturas e o que falta receber organizados num só sítio.",
  PRO: "A sua equipa factura todos os dias? Trabalhem em conjunto e deixem de ficar sem documentos a meio do mês.",
  MAX: "Para empresas com muito movimento. Mais pessoas a facturar e margem folgada para os meses mais fortes.",
};

const SUBSCRIPTION_FAQ: FaqItem[] = [
  {
    question: "Porque é que o plano de 1 mês só tem o Start?",
    answer:
      "O Start é a porta de entrada, para quem quer experimentar sem compromisso. Os planos Essencial, Pro e Max pagam-se por 3, 6 ou 12 meses, e quanto mais tempo escolher, menos paga por mês.",
  },
  {
    question: "Os documentos por mês acumulam?",
    answer:
      "Não. O limite vale para cada mês do calendário e recomeça no dia 1, seja qual for a duração. Um Essencial de 12 meses tem 50 documentos em cada um dos 12 meses.",
  },
  {
    question: "Como vou pagar?",
    answer:
      "Por referência, que paga no Multicaixa Express ou num ATM. A subscrição activa-se automaticamente quando o pagamento é confirmado, sem enviar comprovativos.",
  },
  {
    question: "Porque ainda não consigo escolher um plano?",
    answer:
      "Os pagamentos por referência ainda estão a ser preparados. Até lá os preços ficam aqui para consulta, e nenhuma referência é gerada.",
  },
  {
    question: "Os preços incluem IVA?",
    answer: "Estamos a confirmar o enquadramento fiscal da subscrição com o contabilista. Quando estiver confirmado, fica escrito aqui.",
  },
  {
    question: "Preciso de mais utilizadores ou documentos do que o Max.",
    answer: "O Enterprise é feito à medida: utilizadores, documentos e condições acertados num contrato com a nossa equipa.",
  },
];

/** Planos e preços da subscrição. Só consulta: a compra abre com os pagamentos EasyPay (Fase 5). */
export function PlansOverview({ catalog }: { catalog: PlanCatalog }) {
  const [duration, setDuration] = useState<Duration>("QUARTERLY");
  const plans = plansForDuration(catalog, duration);

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = DURATIONS[(index + step + DURATIONS.length) % DURATIONS.length];
    setDuration(next);
    document.getElementById(`duration-tab-${next}`)?.focus();
  }

  return (
    <>
      <PageHeader
        title="Subscrição"
        description="Escolha quanto tempo quer pagar de cada vez e o plano que serve a sua empresa."
        help={<FaqButton items={SUBSCRIPTION_FAQ} />}
      />

      <GlassCard className="mb-4">
        <SectionHeader
          icon={<Gem className="size-5" />}
          title="A sua subscrição"
          description="Período experimental de 30 dias, com tudo disponível para conhecer o VN INVOICE"
          action={<StatusBadge tone="info">Pagamentos em breve</StatusBadge>}
        />
        <p className="mt-3 text-xs leading-relaxed text-ink-subtle">
          Estes são os planos e preços aprovados. A compra abre quando os pagamentos por referência no Multicaixa Express ou
          ATM estiverem disponíveis. Nessa altura a subscrição passa a activar-se automaticamente, logo que o pagamento é confirmado.
        </p>
      </GlassCard>

      <div role="tablist" aria-label="Duração da subscrição" className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {DURATIONS.map((d, i) => (
          <button
            key={d}
            id={`duration-tab-${d}`}
            role="tab"
            type="button"
            aria-selected={duration === d}
            aria-controls="duration-panel"
            tabIndex={duration === d ? 0 : -1}
            onClick={() => setDuration(d)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={cn(
              "flex min-h-10 shrink-0 items-center rounded-full px-4 text-xs font-semibold transition-colors",
              duration === d ? "glass-accent" : "glass-subtle text-ink-muted hover:text-ink",
            )}
          >
            {TAB_LABEL[d]}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="duration-panel"
        aria-labelledby={`duration-tab-${duration}`}
        className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", plans.length > 2 && "xl:grid-cols-4")}
      >
        {plans.map((plan) => (
          <PlanCard key={plan.code} plan={plan} duration={duration} />
        ))}
      </div>
    </>
  );
}

function PlanCard({ plan, duration }: { plan: CatalogPlan; duration: Duration }) {
  const price = plan.prices[duration];
  const savings = savingsVsQuarterly(plan, duration);

  if (!plan.limits || !price) {
    return (
      <GlassCard className="flex flex-col gap-4" aria-label={`Plano ${plan.name}`}>
        <PlanTitle name={plan.name} />
        <div>
          <p className="font-display text-2xl font-extrabold text-ink">Personalizado</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-subtle">
            Utilizadores, documentos e condições acertados num contrato com a nossa equipa.
          </p>
        </div>
        <ul className="flex flex-col gap-2 text-xs text-ink-muted">
          <Feature icon={<Building2 className="size-4" />}>Para empresas com vários departamentos ou grande volume</Feature>
        </ul>
        <GlassLinkButton href="/app/help" variant="glass" className="mt-auto w-full">
          Falar connosco
        </GlassLinkButton>
      </GlassCard>
    );
  }

  return (
    <GlassCard className="flex flex-col gap-4" aria-label={`Plano ${plan.name}`}>
      <PlanTitle name={plan.name} badge={savings ? <StatusBadge tone="success">Poupa {savings}%</StatusBadge> : null} />
      <div>
        <p className="tabular font-display text-2xl font-extrabold text-ink">{formatMoney(price)}</p>
        {PLAN_PITCH[plan.code] && <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{PLAN_PITCH[plan.code]}</p>}
      </div>
      <ul className="flex flex-col gap-2 text-xs text-ink-muted">
        <Feature icon={<Users className="size-4" />}>
          {plan.limits.users} {plan.limits.users === 1 ? "utilizador" : "utilizadores"}
        </Feature>
        <Feature icon={<FileText className="size-4" />}>{plan.limits.documentsPerMonth} documentos por mês</Feature>
      </ul>
      <div className="mt-auto flex flex-col gap-1.5">
        <GlassButton variant="accent" className="w-full" disabled aria-describedby={`unavailable-${plan.code}`}>
          Escolher {plan.name}
        </GlassButton>
        <p id={`unavailable-${plan.code}`} className="text-center text-[11px] text-ink-subtle">
          Disponível quando os pagamentos abrirem
        </p>
      </div>
    </GlassCard>
  );
}

function PlanTitle({ name, badge }: { name: string; badge?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-display text-base font-bold uppercase tracking-wide text-ink">{name}</h2>
      {badge}
    </div>
  );
}

function Feature({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className="text-primary">
        {icon}
      </span>
      {children}
    </li>
  );
}
