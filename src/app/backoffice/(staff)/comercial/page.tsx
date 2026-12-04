import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PlanPublish } from "@/components/backoffice/plan-publish";
import { PromoCreateForm, PromoDeactivate } from "@/components/backoffice/promo-manager";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { catalogView, commercialSettings, promoView } from "@/modules/platform-admin/commercial-store";
import { DURATION_LABELS } from "@/modules/platform-admin/domain/labels";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Comercial" };

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Luanda" });
const lastDay = (iso: string) => DATE.format(new Date(new Date(iso).getTime() - 1));

const PROMO_STATES: Record<string, { label: string; tone: "success" | "info" | "neutral" | "warning" }> = {
  running: { label: "Em curso", tone: "success" },
  scheduled: { label: "Agendado", tone: "info" },
  ended: { label: "Terminado", tone: "neutral" },
  exhausted: { label: "Esgotado", tone: "warning" },
  inactive: { label: "Desactivado", tone: "neutral" },
};
const VERSION_STATES: Record<string, { label: string; tone: "success" | "info" | "neutral" }> = {
  published: { label: "Publicada", tone: "success" },
  draft: { label: "Rascunho", tone: "info" },
  retired: { label: "Retirada", tone: "neutral" },
};

export default async function Page() {
  const context = await requirePlatformPermission("settings.read");
  const settings = commercialSettings();
  const [promos, catalog] = await Promise.all([promoView(), context.can("plan.read") ? catalogView() : Promise.resolve(null)]);
  const canManagePromos = context.can("promo.manage");
  const canPublish = context.can("plan.publish");

  return (
    <>
      <PageHeader
        title="Comercial"
        description="As regras que o servidor aplica neste momento, os códigos promocionais e o catálogo. Os planos e preços mudam só com uma nova versão decidida pelo responsável; aqui só se publica o que foi decidido."
      />
      <div className="flex flex-col gap-4">
        <GlassCard>
          <h2 className="mb-3 font-display text-base font-bold text-ink">Regras em vigor</h2>
          <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
            <Rule label="Experiência gratuita">
              {settings.trialDays} dias, uma única vez por empresa. Não há prolongamento: terminada a experiência, a empresa paga um plano.
            </Rule>
            <Rule label="Avisos do fim da experiência">{settings.trialNoticeDays.join(", ")} dias antes</Rule>
            <Rule label="Prazo de uma referência">{settings.paymentWindowHours} horas</Rule>
            <Rule label="Tolerância depois do prazo">{settings.settlementGraceMinutes} minutos para a confirmação da EasyPay chegar</Rule>
            <Rule label="Período de carência">
              {settings.graceDays === 0
                ? "Nenhum: a conta pausa no fim do período pago"
                : `${settings.graceDays} dias de pagamento em atraso depois do fim do período pago, antes de a subscrição expirar`}
            </Rule>
            <Rule label="Avisos de renovação">
              Mensal: {settings.renewalNoticeDays.monthly.join(", ")} dias antes. Trimestral, semestral e anual: {settings.renewalNoticeDays.longer.join(", ")} dias antes.
            </Rule>
            <Rule label="Descontos possíveis">{settings.promoPercents.map((p) => `${p}%`).join(", ")}</Rule>
            <Rule label="Termos em vigor">
              Versão {settings.termsVersion}, de {settings.termsUpdatedAt}
            </Rule>
            <Rule label="Pagamento por referência">
              {settings.referencePayments ? (
                <StatusBadge tone="success">Ligado</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Desligado: faltam as credenciais da EasyPay no servidor</StatusBadge>
              )}
            </Rule>
            <Rule label="Confirmação de pagamentos">Só automática, pela EasyPay. Ninguém marca um pagamento como pago à mão.</Rule>
            <Rule label="Newsletter e campanhas">Ainda não existem. Chegam na Fase 7.</Rule>
          </dl>
        </GlassCard>

        {canManagePromos && <PromoCreateForm percents={settings.promoPercents} />}

        <GlassCard className="overflow-x-auto p-0 sm:p-0">
          <h2 className="px-4 pt-4 font-display text-base font-bold text-ink sm:px-6 sm:pt-5">Códigos promocionais</h2>
          <p className="px-4 pb-2 text-[11px] text-ink-subtle sm:px-6">Os usos contam os pedidos pagos e as referências por pagar ainda dentro do prazo.</p>
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="text-ink-muted">
              <tr className="border-b border-white/60">
                <th className="px-4 py-3 font-semibold sm:px-6">Código</th>
                <th className="px-4 py-3 font-semibold">Desconto</th>
                <th className="px-4 py-3 font-semibold">Válido</th>
                <th className="px-4 py-3 font-semibold">Usos</th>
                <th className="px-4 py-3 font-semibold">Onde vale</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                {canManagePromos && (
                  <th className="px-4 py-3 font-semibold">
                    <span className="sr-only">Acções</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {promos.map((p) => {
                const state = PROMO_STATES[p.state];
                return (
                  <tr key={p.id} className="border-b border-white/40 align-top last:border-0">
                    <td className="px-4 py-3 font-semibold text-ink sm:px-6">{p.code}</td>
                    <td className="px-4 py-3 text-ink">{p.percent}%</td>
                    <td className="px-4 py-3 text-ink-muted">
                      {DATE.format(new Date(p.validFrom))} a {lastDay(p.validUntil)}
                    </td>
                    <td className="px-4 py-3 text-ink">
                      {p.used} de {p.maxUses}
                      <p className="text-ink-subtle">até {p.maxUsesPerTenant} por empresa</p>
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {p.planCodes.join(", ")}
                      <p className="text-ink-subtle">{p.durations.map((d) => DURATION_LABELS[d] ?? d).join(", ")}</p>
                      {p.firstPurchaseOnly && <p className="text-ink-subtle">só na primeira compra</p>}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                    </td>
                    {canManagePromos && <td className="px-4 py-3 text-right">{p.state !== "inactive" && <PromoDeactivate id={p.id} code={p.code} />}</td>}
                  </tr>
                );
              })}
              {!promos.length && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-subtle">
                    Ainda não há códigos promocionais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </GlassCard>

        {catalog && (
          <GlassCard className="overflow-x-auto p-0 sm:p-0">
            <h2 className="px-4 pt-4 font-display text-base font-bold text-ink sm:px-6 sm:pt-5">Catálogo de planos</h2>
            <p className="px-4 pb-2 text-[11px] text-ink-subtle sm:px-6">
              Os preços são sem IVA, já com o Imposto do Selo incluído, e não se editam aqui. Um rascunho publica-se uma vez e depois não muda. Cada contrato fica preso à versão que a empresa pagou; uma versão nova vale para compras novas.
            </p>
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="text-ink-muted">
                <tr className="border-b border-white/60">
                  <th className="px-4 py-3 font-semibold sm:px-6">Plano</th>
                  <th className="px-4 py-3 font-semibold">Versão</th>
                  <th className="px-4 py-3 font-semibold">Limites</th>
                  <th className="px-4 py-3 font-semibold">Preços</th>
                  <th className="px-4 py-3 font-semibold">Decidida</th>
                  {canPublish && (
                    <th className="px-4 py-3 font-semibold">
                      <span className="sr-only">Acções</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {catalog.map((v) => {
                  const state = VERSION_STATES[v.status] ?? { label: v.status, tone: "neutral" as const };
                  return (
                    <tr key={v.id} className="border-b border-white/40 align-top last:border-0">
                      <td className="px-4 py-3 sm:px-6">
                        <p className="font-semibold text-ink">{v.planName}</p>
                        {v.privateFor && <p className="text-ink-subtle">privado para {v.privateFor}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="mr-2 text-ink">v{v.version}</span>
                        <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-ink-muted">
                        {v.limits ? (
                          <>
                            {v.limits.users === 1 ? "1 utilizador" : `${v.limits.users ?? "?"} utilizadores`}
                            <p>{v.limits.documentsPerMonth ?? "?"} documentos por mês</p>
                          </>
                        ) : (
                          "Por contrato"
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink">
                        {v.prices.length
                          ? v.prices.map((p) => (
                              <p key={p.duration}>
                                {DURATION_LABELS[p.duration] ?? p.duration}: {formatMoney(p.amount)}
                              </p>
                            ))
                          : <span className="text-ink-subtle">Sob proposta</span>}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">
                        {v.decidedAt ?? "Sem data"}
                        {v.publishedAt && <p className="text-ink-subtle">publicada a {DATE.format(new Date(v.publishedAt))}</p>}
                      </td>
                      {canPublish && (
                        <td className="px-4 py-3 text-right">{v.status === "draft" && <PlanPublish id={v.id} planName={v.planName} version={v.version} />}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </GlassCard>
        )}
      </div>
    </>
  );
}

function Rule({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-ink-subtle">{label}</dt>
      <dd className="font-semibold text-ink">{children}</dd>
    </div>
  );
}
