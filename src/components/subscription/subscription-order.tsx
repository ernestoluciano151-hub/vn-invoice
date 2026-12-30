"use client";

import { useEffect, useState } from "react";
import { ReceiptText } from "lucide-react";
import { cancelSubscriptionOrder, placeSubscriptionOrder, quoteSubscriptionOrder, type OrderQuoteView } from "@/app/app/subscription/actions";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput } from "@/components/ui/field";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { ConfirmDialog, GlassModal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { formatMoney } from "@/modules/invoicing/domain/money";
import type { Duration } from "@/modules/plans/domain/catalog";
import type { PendingOrder } from "@/modules/subscriptions/orders-store";
import { OrderPayment, type OrderPaymentView } from "./order-payment";

export const DURATION_LABEL: Record<Duration, string> = {
  MONTHLY: "1 mês",
  QUARTERLY: "3 meses",
  SEMIANNUAL: "6 meses",
  ANNUAL: "12 meses",
};

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Luanda" });
const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

const PAYMENT_NEXT =
  "Ao gerar a referência, o pedido fica no topo desta página com a entidade, a referência e o valor, para pagar no Multicaixa Express, num ATM ou no internet banking. A referência vale 24 horas. O plano fica disponível assim que o pagamento for confirmado.";

function startsText(q: OrderQuoteView): string {
  switch (q.startsOn) {
    case "period_end":
      return q.periodEndsAt
        ? `O novo período começa a ${DATE.format(new Date(q.periodEndsAt))}, quando o actual terminar. Se o plano for menor, ninguém sai da equipa, mas só pode convidar alguém quando houver lugar.`
        : "O novo período começa quando o actual terminar.";
    case "payment":
      if (q.kind === "upgrade") {
        return "O novo plano começa assim que o pagamento chegar, com a duração completa. O plano actual fica para trás e os dias que faltavam já estão no desconto.";
      }
      return q.status === "trialing"
        ? "O plano começa assim que o pagamento chegar e o período de experiência termina nesse momento."
        : "O plano começa assim que o pagamento chegar.";
  }
}

/** Linhas do valor: preço do dia, o desconto que se aplica e o total. */
function AmountLines({
  base,
  daysDiscount,
  remainingDays,
  promo,
  promoDiscount,
  total,
}: {
  base: string;
  daysDiscount: string;
  remainingDays: number | null;
  promo: { code: string; percent: number } | null;
  promoDiscount: string;
  total: string;
}) {
  return (
    <dl className="flex flex-col gap-2 text-xs">
      <div className="flex justify-between gap-3">
        <dt className="text-ink-muted">Preço do plano</dt>
        <dd className="tabular font-semibold text-ink">{formatMoney(base)}</dd>
      </div>
      {remainingDays !== null && (
        <div className="flex justify-between gap-3">
          <dt className="text-ink-muted">
            Desconto {remainingDays === 1 ? "do dia que falta" : `dos ${remainingDays} dias que faltam`} do plano actual
          </dt>
          <dd className="tabular font-semibold text-success-ink">− {formatMoney(daysDiscount)}</dd>
        </div>
      )}
      {promo && (
        <div className="flex justify-between gap-3">
          <dt className="text-ink-muted">
            Código {promo.code} ({promo.percent}%)
          </dt>
          <dd className="tabular font-semibold text-success-ink">− {formatMoney(promoDiscount)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-3 border-t border-white/60 pt-2">
        <dt className="font-bold text-ink">Total a pagar</dt>
        <dd className="tabular font-display text-base font-extrabold text-ink">{formatMoney(total)}</dd>
      </div>
    </dl>
  );
}

/**
 * Janela do pedido: o servidor calcula; aqui só se mostra e se confirma. Monta-se uma vez por plano escolhido
 * (com `key`), por isso começa sempre limpa.
 */
export function OrderDialog({
  target,
  onClose,
}: {
  target: { planCode: string; planName: string; duration: Duration };
  onClose: () => void;
}) {
  const toast = useToast();
  const [quote, setQuote] = useState<OrderQuoteView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"quote" | "code" | "place" | null>("quote");

  useEffect(() => {
    let live = true;
    quoteSubscriptionOrder({ planCode: target.planCode, duration: target.duration }).then((result) => {
      if (!live) return;
      setBusy(null);
      if (result.ok) setQuote(result.value);
      else setError(result.error);
    });
    return () => {
      live = false;
    };
  }, [target]);

  async function applyCode() {
    setBusy("code");
    setCodeError(null);
    const result = await quoteSubscriptionOrder({ planCode: target.planCode, duration: target.duration, promoCode: code });
    setBusy(null);
    if (result.ok) setQuote(result.value);
    else setCodeError(result.error);
  }

  async function place() {
    if (!quote) return;
    setBusy("place");
    setPlaceError(null);
    const result = await placeSubscriptionOrder({ planCode: target.planCode, duration: target.duration, promoCode: quote.promo?.code });
    setBusy(null);
    if (!result.ok) {
      // Dentro da janela: uma notificação ficava desfocada por trás dela.
      setPlaceError(result.error);
      return;
    }
    toast({ tone: "success", title: "Referência gerada", description: "Já pode pagar. Os dados estão no topo da página." });
    onClose();
  }

  return (
    <GlassModal
      open
      onClose={onClose}
      title={`Plano ${target.planName}, ${DURATION_LABEL[target.duration]}`}
      description="O valor é calculado no servidor com o preço de hoje, que fica guardado no pedido."
      size="sm"
      footer={
        <>
          <GlassButton variant="ghost" onClick={onClose}>
            Voltar
          </GlassButton>
          <GlassButton variant="accent" onClick={place} loading={busy === "place"} disabled={!quote || busy !== null}>
            Gerar referência
          </GlassButton>
        </>
      }
    >
      {busy === "quote" && <p className="text-xs text-ink-subtle">A calcular o valor…</p>}
      {error && (
        <p role="alert" className="text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
      {quote && (
        <div className="flex flex-col gap-4">
          <AmountLines
            base={quote.baseAmount}
            daysDiscount={quote.daysDiscount}
            remainingDays={quote.remainingDays}
            promo={quote.promo}
            promoDiscount={quote.promoDiscount}
            total={quote.amountDue}
          />
          <p className="text-xs leading-relaxed text-ink-muted">{startsText(quote)}</p>
          {quote.kind === "upgrade" ? (
            <p className="text-[11px] leading-relaxed text-ink-subtle">
              Num upgrade, os dias que faltam já se convertem em desconto e não se juntam a códigos promocionais.
            </p>
          ) : (
            <Field label="Código promocional" error={codeError ?? undefined} hint={quote.promo ? "Código aplicado." : undefined}>
              {({ id, describedBy, invalid }) => (
                <div className="flex gap-2">
                  <GlassInput
                    id={id}
                    aria-describedby={describedBy}
                    invalid={invalid}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={32}
                  />
                  <GlassButton onClick={applyCode} loading={busy === "code"} disabled={!code.trim() || busy !== null}>
                    Aplicar
                  </GlassButton>
                </div>
              )}
            </Field>
          )}
          <p className="text-[11px] leading-relaxed text-ink-subtle">{PAYMENT_NEXT}</p>
          {placeError && (
            <div role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs text-danger-ink">
              <p className="font-bold">Não foi possível gerar a referência</p>
              <p className="mt-0.5">{placeError}</p>
            </div>
          )}
        </div>
      )}
    </GlassModal>
  );
}

const KIND_LABEL: Record<PendingOrder["kind"], string> = {
  purchase: "Compra",
  renewal: "Renovação",
  upgrade: "Upgrade imediato",
};

/** Pedido por pagar, no topo da página da subscrição. */
export function PendingOrderCard({ order, canCancel, payment }: { order: PendingOrder; canCancel: boolean; payment: OrderPaymentView }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function cancel() {
    setBusy(true);
    const result = await cancelSubscriptionOrder(order.id);
    setBusy(false);
    setConfirming(false);
    if (!result.ok) {
      toast({ tone: "error", title: "Não foi possível cancelar", description: result.error });
      return;
    }
    toast({ tone: "success", title: "Pedido cancelado" });
  }

  return (
    <GlassCard className="mb-4 flex flex-col gap-4" aria-label="Pedido por pagar">
      <SectionHeader
        icon={<ReceiptText className="size-4" />}
        title={`${KIND_LABEL[order.kind]}: plano ${order.planName}, ${DURATION_LABEL[order.duration]}`}
        description={`Espera pelo pagamento até ${DATE_TIME.format(new Date(order.expiresAt))}.`}
        action={<StatusBadge tone="warning">À espera de pagamento</StatusBadge>}
      />
      <AmountLines
        base={order.baseAmount}
        daysDiscount={order.daysDiscount}
        remainingDays={order.kind === "upgrade" ? order.remainingDays : null}
        promo={order.promoCode && order.promoPercent ? { code: order.promoCode, percent: order.promoPercent } : null}
        promoDiscount={order.promoDiscount}
        total={order.amountDue}
      />
      <OrderPayment orderId={order.id} amount={order.amountDue} expiresAt={order.expiresAt} payment={payment} canPay={canCancel} />
      {canCancel && !payment.attempt?.reference && (
        <div className="flex justify-end">
          <GlassButton variant="ghost" size="sm" onClick={() => setConfirming(true)}>
            Cancelar pedido
          </GlassButton>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={cancel}
        loading={busy}
        title="Cancelar este pedido?"
        description="O pedido deixa de esperar pelo pagamento. Se usou um código promocional, ele fica livre outra vez."
        confirmLabel="Cancelar pedido"
        cancelLabel="Manter"
      />
    </GlassCard>
  );
}
