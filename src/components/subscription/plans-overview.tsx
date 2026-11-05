"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Building2, FileText, Users } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { GlassButton, GlassLinkButton } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { DURATION_LABEL, OrderDialog, PendingOrderCard } from "@/components/subscription/subscription-order";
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
import type { PendingOrder } from "@/modules/subscriptions/orders-store";
import type { OrderPaymentView } from "@/components/subscription/order-payment";

/** O que a empresa pode pedir agora (lido no servidor). */
export type OrderingView = {
  /** Só o proprietário escolhe o plano e paga. */
  canOrder: boolean;
  /** Níveis com versão publicada: os únicos que se podem pedir. */
  forSale: readonly CatalogPlan["code"][];
  pending: PendingOrder | null;
  /** Plano e duração do contrato em vigor, para mostrar «Renovar». */
  current: { code: CatalogPlan["code"]; duration: Duration } | null;
  /** Como se paga o pedido por pagar (EasyPay) e a tentativa aberta. */
  payment: OrderPaymentView;
};

const NO_ORDERING: OrderingView = { canOrder: false, forSale: [], pending: null, current: null, payment: { reference: false, attempt: null } };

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
      "Por referência. Ao escolher o plano, gera a entidade e a referência, que paga no Multicaixa Express, num ATM ou no internet banking. Assim que a EasyPay confirma o pagamento, o plano fica disponível na hora, sem enviar comprovativos.",
  },
  {
    question: "Quanto tempo tenho para pagar?",
    answer:
      "72 horas desde que gera a referência. Depois disso a referência expira, e o pedido com ela. Para pagar mais tarde, escolha o plano outra vez.",
  },
  {
    question: "Posso passar para um plano maior a meio?",
    answer:
      "Sim, e muda logo. Os dias que faltam do plano actual convertem-se em desconto no novo, que começa com a duração completa quando o pagamento chegar. Mudar para mais meses no mesmo plano também conta.",
  },
  {
    question: "E para um plano menor?",
    answer:
      "Muda na renovação. Faz o pedido quando quiser, com o preço desse dia, e o novo plano começa quando o actual terminar. Ninguém sai da equipa; se tiver mais pessoas do que o novo plano permite, só pode convidar outra quando houver lugar.",
  },
  {
    question: "Como funcionam os códigos promocionais?",
    answer:
      "Escreva o código ao fazer o pedido e veja o desconto antes de confirmar. Os códigos não se juntam ao desconto de um upgrade e não servem para o Enterprise.",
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

/** Planos e preços da subscrição. O pedido fica guardado; o pagamento abre com a EasyPay (Fase 5). */
export function PlansOverview({
  catalog,
  summary,
  ordering = NO_ORDERING,
}: {
  catalog: PlanCatalog;
  summary?: ReactNode;
  ordering?: OrderingView;
}) {
  const [duration, setDuration] = useState<Duration>(ordering.current?.duration ?? "QUARTERLY");
  const [choosing, setChoosing] = useState<{ planCode: string; planName: string; duration: Duration } | null>(null);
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

      {summary}

      {ordering.pending && <PendingOrderCard order={ordering.pending} canCancel={ordering.canOrder} payment={ordering.payment} />}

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
            {DURATION_LABEL[d]}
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
          <PlanCard
            key={plan.code}
            plan={plan}
            duration={duration}
            ordering={ordering}
            onChoose={() => setChoosing({ planCode: plan.code, planName: plan.name, duration })}
          />
        ))}
      </div>

      {choosing && (
        <OrderDialog key={`${choosing.planCode}:${choosing.duration}`} target={choosing} onClose={() => setChoosing(null)} />
      )}
    </>
  );
}

function unavailableReason(plan: CatalogPlan, ordering: OrderingView): string | null {
  if (!ordering.canOrder) return "Só o proprietário da empresa escolhe o plano";
  if (!ordering.forSale.includes(plan.code)) return "Disponível quando os preços forem publicados";
  if (ordering.pending) return "Já tem um pedido por pagar";
  return null;
}

function PlanCard({
  plan,
  duration,
  ordering,
  onChoose,
}: {
  plan: CatalogPlan;
  duration: Duration;
  ordering: OrderingView;
  onChoose: () => void;
}) {
  const price = plan.prices[duration];
  const savings = savingsVsQuarterly(plan, duration);
  const unavailable = unavailableReason(plan, ordering);
  const isCurrent = ordering.current?.code === plan.code && ordering.current.duration === duration;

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
        <GlassButton
          variant="accent"
          className="w-full"
          disabled={Boolean(unavailable)}
          aria-describedby={unavailable ? `unavailable-${plan.code}` : undefined}
          onClick={onChoose}
        >
          {isCurrent ? "Renovar" : "Escolher"} {plan.name}
        </GlassButton>
        {unavailable && (
          <p id={`unavailable-${plan.code}`} className="text-center text-[11px] text-ink-subtle">
            {unavailable}
          </p>
        )}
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
