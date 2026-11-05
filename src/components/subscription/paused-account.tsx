import { PauseCircle } from "lucide-react";
import type { ReactNode } from "react";
import { GlassLinkButton } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoney } from "@/modules/invoicing/domain/money";

export type PausedAccountView = {
  suspended: boolean;
  /** A conta pausou porque o período de experiência terminou sem um plano pago. */
  trialEnded: boolean;
  companyName: string;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  /** Plano em vigor quando pausou, ou o período de experiência. */
  plan: string;
  /** Desde quando a conta está pausada (ISO). */
  pausedAt: string;
  userName: string;
  userEmail: string;
  /** Só o proprietário paga o plano. */
  canPay: boolean;
  ownerName: string | null;
  pendingOrder: { planName: string; amountDue: string; expiresAt: string } | null;
  /** Contacto por email do suporte; nulo enquanto não estiver disponível. */
  supportEmail: string | null;
};

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Luanda" });
const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 py-2 text-xs sm:text-[13px]">
      <dt className="font-semibold text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

function Question({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-bold text-ink">{title}</h3>
      <p className="text-xs leading-relaxed text-ink-muted sm:text-[13px]">{children}</p>
    </div>
  );
}

/** Página da conta pausada (D-20), no lugar de qualquer serviço da empresa. Só mostra; tudo vem do servidor. */
export function PausedAccount({ view }: { view: PausedAccountView }) {
  const since = DATE.format(new Date(view.pausedAt));
  return (
    <GlassCard className="mx-auto mt-2 flex max-w-4xl flex-col gap-6" aria-labelledby="paused-title">
      <header className="flex flex-col gap-2">
        <h1 id="paused-title" className="font-display text-xl font-extrabold uppercase tracking-tight text-ink sm:text-2xl">
          {view.companyName}
        </h1>
        <p className="flex items-center gap-2 text-sm font-semibold text-danger-ink sm:text-base">
          <PauseCircle aria-hidden className="size-5 shrink-0" />
          {view.suspended ? "A conta desta empresa está suspensa" : "A conta desta empresa está pausada"}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:divide-x md:divide-white/60">
        <div className="flex flex-col gap-5">
          <section aria-labelledby="paused-company">
            <h2 id="paused-company" className="mb-1 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              Empresa
            </h2>
            <dl className="divide-y divide-white/60">
              <Row label="Nome da empresa">{view.companyName}</Row>
              {view.taxId && <Row label="NIF">{view.taxId}</Row>}
              {view.phone && <Row label="Telefone">{view.phone}</Row>}
              {view.email && <Row label="Email">{view.email}</Row>}
              <Row label="Plano">{view.plan}</Row>
              <Row label="Pausada desde">{since}</Row>
              <Row label="Estado">
                <StatusBadge tone="danger">{view.suspended ? "Suspensa" : "Pausada"}</StatusBadge>
              </Row>
            </dl>
          </section>
          <section aria-labelledby="paused-account">
            <h2 id="paused-account" className="mb-1 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              A sua conta
            </h2>
            <dl className="divide-y divide-white/60">
              <Row label="Nome">{view.userName}</Row>
              <Row label="Email">{view.userEmail}</Row>
            </dl>
          </section>
        </div>

        <div className="flex flex-col gap-4 md:pl-6">
          {view.suspended ? (
            <>
              <Question title="Porque está a conta suspensa?">
                A conta está suspensa. Fale connosco para saber mais. Os dados continuam guardados e nada foi apagado.
              </Question>
              <Question title="Como volto a usar o VN INVOICE?">
                {view.supportEmail
                  ? `Escreva-nos para ${view.supportEmail}. A conta continua suspensa até a nossa equipa terminar a verificação, mesmo com a subscrição paga.`
                  : "A conta continua suspensa até a nossa equipa terminar a verificação, mesmo com a subscrição paga. O contacto por email do suporte aparece aqui quando estiver disponível."}
              </Question>
            </>
          ) : (
            <>
              <Question title="Porque está a conta pausada?">
                {view.trialEnded
                  ? `O período de experiência terminou a ${since}. Para continuar a usar a conta, pague um dos planos. Até lá, como ficou acordado nos Termos e Condições, a conta fica parada: documentos, clientes, artigos, relatórios, configurações e utilizadores.`
                  : `A subscrição terminou a ${since} sem ter sido paga. Como ficou acordado nos Termos e Condições, a conta fica parada até ser regularizada: documentos, clientes, artigos, relatórios, configurações e utilizadores.`}
              </Question>
              <Question title="Como volto a usar o VN INVOICE?">
                Pagando um plano em Subscrição, que é a única forma de regularizar. Assim que o pagamento chega, a conta volta a
                funcionar sozinha, sem enviar comprovativos.
              </Question>
              <Question title="E os meus dados?">Ficam guardados. Nada é apagado enquanto a conta está pausada.</Question>
              <Question title="Tenho uma dúvida sobre o pagamento">
                {view.supportEmail ? `Escreva-nos para ${view.supportEmail}.` : "O contacto por email do suporte aparece aqui quando estiver disponível."}
              </Question>
            </>
          )}
        </div>
      </div>

      {!view.suspended && (
        <footer className="flex flex-col gap-3 border-t border-white/60 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-ink-muted sm:text-[13px]">
            {view.pendingOrder
              ? `Tem um pedido do plano ${view.pendingOrder.planName} por pagar, de ${formatMoney(view.pendingOrder.amountDue)}, que espera até ${DATE_TIME.format(new Date(view.pendingOrder.expiresAt))}.`
              : view.canPay
                ? "Escolha o plano que serve a sua empresa e pague por referência no Multicaixa Express, num ATM ou no internet banking."
                : `Só o proprietário da empresa pode pagar o plano${view.ownerName ? `: fale com ${view.ownerName}` : ""}.`}
          </p>
          {view.canPay && (
            <GlassLinkButton href="/app/subscription" variant="accent" className="shrink-0">
              {view.pendingOrder ? "Ver o pedido" : "Escolher plano"}
            </GlassLinkButton>
          )}
        </footer>
      )}
    </GlassCard>
  );
}
