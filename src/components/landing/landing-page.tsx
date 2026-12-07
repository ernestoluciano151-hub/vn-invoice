import Link from "next/link";
import {
  BarChart3,
  BookUser,
  FileText,
  Info,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Brand } from "@/components/layout/brand";
import { GlassLinkButton } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PLAN_PITCH, PRICE_TAX_NOTE } from "@/components/subscription/plan-pitch";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { DURATIONS, savingsVsQuarterly, type CatalogPlan, type Duration, type PlanLimits } from "@/modules/plans/domain/catalog";

/** Produtor do software (o mesmo da página provisória e do registo no Portal do Parceiro da AGT). */
export const PRODUCER = { name: "Versão de Negócios SU, LDA", taxId: "5002174308", phone: "+244 938 457 563", tel: "+244938457563" };

/** Caixas partilhadas do Microsoft 365 (D-36, criadas a 07/12/2026). Endereços aprovados pelo responsável a 08/12/2026. */
export const CONTACT_EMAILS = { support: "suporte@vninvoice.co.ao", info: "info@vninvoice.co.ao" };

/** Estado real perante a AGT: não certificado (CLAUDE.md, «Nunca»). Texto para aprovar pelo responsável. */
export const AGT_STATUS =
  "O VN INVOICE ainda não está certificado pela Administração Geral Tributária. Estamos a tratar do processo de certificação e avisamos todos os clientes quando estiver concluído.";

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: FileText,
    title: "Todos os documentos de venda",
    text: "Facturas, facturas-recibo, pró-formas, facturas de adiantamento e globais, notas de crédito e de débito e recibos, com numeração automática.",
  },
  {
    icon: BookUser,
    title: "Clientes e artigos",
    text: "Guarde os dados dos clientes e o catálogo de produtos e serviços, e preencha cada factura em poucos segundos.",
  },
  {
    icon: Wallet,
    title: "O que falta receber",
    text: "Registe os pagamentos e veja num instante que facturas estão por pagar e há quanto tempo.",
  },
  {
    icon: Mail,
    title: "PDF e envio por email",
    text: "Cada documento sai em PDF, pronto a enviar ao cliente por email com a mensagem da sua empresa.",
  },
  {
    icon: BarChart3,
    title: "Relatórios",
    text: "Documentos do período, facturado por cliente, valores em aberto por antiguidade e IVA por taxa, sem fazer contas à mão.",
  },
  {
    icon: ShieldCheck,
    title: "Equipa e segurança",
    text: "Convide a equipa com papéis diferentes, como contabilista ou operador, e proteja a entrada com verificação em dois passos.",
  },
];

const DURATION_TEXT: Record<Duration, string> = {
  MONTHLY: "1 mês",
  QUARTERLY: "3 meses",
  SEMIANNUAL: "6 meses",
  ANNUAL: "12 meses",
};

const LANDING_FAQ: FaqItem[] = [
  {
    question: "Preciso de instalar alguma coisa?",
    answer:
      "Não. O VN INVOICE funciona no browser do computador, do tablet ou do telemóvel. No telemóvel pode adicioná-lo ao ecrã principal e abri-lo como uma aplicação.",
  },
  {
    question: "O período experimental tem algum custo?",
    answer: "Nenhum. Durante 30 dias usa tudo o que o plano Pro inclui, sem pagar nada e sem deixar dados de pagamento.",
  },
  {
    question: "O que acontece no fim dos 30 dias?",
    answer:
      "Escolhe o plano e o tempo que quer pagar de cada vez. Se não escolher nenhum, a conta fica em pausa até regularizar e os seus dados continuam guardados.",
  },
  {
    question: "Os documentos por mês acumulam?",
    answer: "Não. O limite vale para cada mês do calendário e recomeça no dia 1, seja qual for o tempo que pagou.",
  },
  { question: "O VN INVOICE já está certificado pela AGT?", answer: AGT_STATUS },
  {
    question: "Quem vê os dados da minha empresa?",
    answer:
      "Só as pessoas que convidar, cada uma com o papel que lhe der. Cada empresa trabalha num espaço separado e a entrada pode ser protegida com verificação em dois passos.",
  },
];

/** Apresentação pública em vninvoice.co.ao (revisão da D-35 a 07/11/2026). Só funcionalidades que já existem. */
export function LandingPage({ plans, trial }: { plans: readonly CatalogPlan[]; trial: PlanLimits | null }) {
  return (
    <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-16 px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="rounded-full bg-white/90 py-2 pl-2 pr-5 shadow-lg shadow-slate-950/20">
          <Brand />
        </div>
        <nav aria-label="Conta" className="flex items-center gap-2">
          <GlassLinkButton href="/entrar">Entrar</GlassLinkButton>
          <GlassLinkButton href="/registar" variant="accent">
            Criar conta
          </GlassLinkButton>
        </nav>
      </header>

      <main className="flex flex-col gap-16">
        <section aria-labelledby="hero-title" className="flex max-w-3xl flex-col gap-5">
          <p className="text-sm font-semibold uppercase tracking-wider text-blue-300">Software de facturação online</p>
          <h1 id="hero-title" className="font-display text-4xl font-extrabold leading-tight tracking-tight text-white sm:text-5xl">
            As facturas e os recebimentos da sua empresa, num só sítio
          </h1>
          <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
            O VN INVOICE foi feito para empresas em Angola. Passe facturas e recibos em kwanzas, envie-os por email aos
            clientes e saiba sempre quem já pagou e quem ainda lhe deve.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <GlassLinkButton href="/registar" variant="accent" size="lg">
              Experimentar 30 dias grátis
            </GlassLinkButton>
            <GlassLinkButton href="/entrar" size="lg">
              Já tenho conta
            </GlassLinkButton>
          </div>
          <p className="text-sm text-slate-400">Para começar não paga nada nem deixa dados de pagamento.</p>
        </section>

        <GlassCard aria-labelledby="agt-title" className="flex max-w-3xl items-start gap-3">
          <Info aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <div>
            <h2 id="agt-title" className="font-display text-sm font-bold text-ink">
              Certificação pela AGT
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">{AGT_STATUS}</p>
          </div>
        </GlassCard>

        <section aria-labelledby="features-title" className="flex flex-col gap-6">
          <h2 id="features-title" className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            O que pode fazer
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="glass glass-specular flex flex-col gap-2 rounded-glass p-5">
                <Icon aria-hidden className="size-6 text-primary" />
                <h3 className="font-display text-base font-bold text-ink">{title}</h3>
                <p className="text-sm leading-relaxed text-ink-muted">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <GlassCard aria-labelledby="trial-title" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Sparkles aria-hidden className="mt-1 size-6 shrink-0 text-primary" />
            <div>
              <h2 id="trial-title" className="font-display text-xl font-extrabold tracking-tight text-ink">
                Experimente grátis durante 30 dias
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-muted">
                Ao criar a conta, a sua empresa tem 30 dias com tudo o que o plano Pro inclui
                {trial ? `: ${people(trial.users)} e ${documents(trial.documentsPerMonth)}` : ""}. No fim, escolhe o plano
                que lhe serve. Se não escolher nenhum, a conta fica em pausa e os seus dados continuam guardados.
              </p>
            </div>
          </div>
          <GlassLinkButton href="/registar" variant="accent" size="lg" className="shrink-0">
            Criar conta grátis
          </GlassLinkButton>
        </GlassCard>

        {plans.length > 0 && (
          <section aria-labelledby="plans-title" className="flex flex-col gap-6">
            <div className="flex items-center gap-3">
              <h2 id="plans-title" className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Planos e preços
              </h2>
              <FaqButton items={LANDING_FAQ} />
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans
                .filter((p) => p.code !== "ENTERPRISE")
                .map((plan) => (
                  <PlanCard key={plan.code} plan={plan} />
                ))}
            </ul>
            {plans.some((p) => p.code === "ENTERPRISE") && (
              <p className="text-sm text-slate-300">
                Precisa de mais pessoas ou documentos? O Enterprise é feito à medida, com utilizadores, documentos e condições
                acertados em contrato. Ligue-nos para o{" "}
                <a href={`tel:${PRODUCER.tel}`} className="font-semibold text-white underline underline-offset-2">
                  {PRODUCER.phone}
                </a>{" "}
                ou escreva para{" "}
                <a href={`mailto:${CONTACT_EMAILS.info}`} className="font-semibold text-white underline underline-offset-2">
                  {CONTACT_EMAILS.info}
                </a>
                .
              </p>
            )}
            <p className="text-sm text-slate-400">{PRICE_TAX_NOTE}</p>
          </section>
        )}
        {plans.length === 0 && (
          <div className="flex items-center gap-3">
            <p className="text-sm text-slate-300">Tem dúvidas sobre o VN INVOICE?</p>
            <FaqButton items={LANDING_FAQ} />
          </div>
        )}
      </main>

      <footer className="mt-auto flex flex-col gap-3 border-t border-white/10 pt-6 text-sm text-slate-400 sm:flex-row sm:items-center sm:justify-between">
        <p>
          VN INVOICE é um produto da {PRODUCER.name}, NIF {PRODUCER.taxId}. Telefone{" "}
          <a href={`tel:${PRODUCER.tel}`} className="text-slate-200 underline underline-offset-2">
            {PRODUCER.phone}
          </a>
          . Suporte:{" "}
          <a href={`mailto:${CONTACT_EMAILS.support}`} className="text-slate-200 underline underline-offset-2">
            {CONTACT_EMAILS.support}
          </a>
          . Informações:{" "}
          <a href={`mailto:${CONTACT_EMAILS.info}`} className="text-slate-200 underline underline-offset-2">
            {CONTACT_EMAILS.info}
          </a>
          .
        </p>
        <nav aria-label="Ligações" className="flex flex-wrap gap-4">
          <Link href="/termos" className="text-slate-200 hover:text-white">
            Termos e Condições
          </Link>
          <Link href="/entrar" className="text-slate-200 hover:text-white">
            Entrar
          </Link>
          <Link href="/registar" className="text-slate-200 hover:text-white">
            Criar conta
          </Link>
        </nav>
      </footer>
    </div>
  );
}

function PlanCard({ plan }: { plan: CatalogPlan }) {
  const durations = DURATIONS.filter((d) => plan.prices[d] !== undefined);
  return (
    <li className="glass glass-specular flex flex-col gap-3 rounded-glass p-5">
      <div>
        <h3 className="font-display text-lg font-extrabold text-ink">{plan.name}</h3>
        {PLAN_PITCH[plan.code] && <p className="mt-1 text-sm leading-relaxed text-ink-muted">{PLAN_PITCH[plan.code]}</p>}
      </div>
      {plan.limits && (
        <p className="flex items-center gap-2 text-sm text-ink">
          <Users aria-hidden className="size-4 shrink-0 text-primary" />
          {people(plan.limits.users)}, {documents(plan.limits.documentsPerMonth)}
        </p>
      )}
      <dl className="mt-auto flex flex-col gap-1.5 text-sm">
        {durations.map((d) => {
          const savings = savingsVsQuarterly(plan, d);
          return (
            <div key={d} className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-muted">
                {DURATION_TEXT[d]}
                {savings !== null && savings > 0 && (
                  <span className="ml-1.5 text-xs font-semibold text-success-ink">poupa {formatPercent(savings)}</span>
                )}
              </dt>
              <dd className="font-display font-bold tabular-nums text-ink">{formatMoney(plan.prices[d]!)}</dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

function people(n: number): string {
  return n === 1 ? "1 utilizador" : `${n} utilizadores`;
}

function documents(n: number): string {
  return n === 1 ? "1 documento por mês" : `${n} documentos por mês`;
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat("pt-AO", { maximumFractionDigits: 1 }).format(value)}%`;
}
