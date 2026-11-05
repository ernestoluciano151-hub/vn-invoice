"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/modules/invoicing/domain/money";
import { PAYMENTS_UNAVAILABLE } from "@/modules/payments/domain/messages";
import type { AttemptView } from "@/modules/payments/store";

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });

/** De quanto em quanto tempo a página volta a ler o pedido no servidor enquanto espera pelo pagamento. */
const REFRESH_MS = 15_000;

/** O que a página sabe sobre o pagamento do pedido (lido no servidor). */
export type OrderPaymentView = {
  /** A API da EasyPay está configurada: há pagamento por referência. */
  reference: boolean;
  attempt: AttemptView | null;
};

/** O prazo que conta para o cliente: o mais cedo entre o do pedido e o que a EasyPay devolveu para a referência. */
function deadline(orderExpiresAt: string, dueAt: string | null): Date {
  const order = new Date(orderExpiresAt);
  const due = dueAt ? new Date(dueAt) : null;
  return due && !Number.isNaN(due.getTime()) && due < order ? due : order;
}

/**
 * Pagamento do pedido por referência (por agora o único meio, decidido a 04/11/2026). A referência gera-se com
 * o pedido; aqui só se mostra. Não há confirmação à mão: quando a EasyPay avisa que a referência foi paga, o
 * servidor confirma na API e activa o plano. Enquanto espera, a página volta a ler o estado no servidor, para o
 * plano aparecer assim que estiver activo.
 */
export function OrderPayment({ amount, expiresAt, payment, canPay }: { amount: string; expiresAt: string; payment: OrderPaymentView; canPay: boolean }) {
  const router = useRouter();
  const waiting = Boolean(payment.attempt?.reference);

  useEffect(() => {
    if (!waiting) return;
    const until = new Date(expiresAt).getTime();
    const tick = () => {
      if (document.visibilityState === "visible" && Date.now() < until) router.refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [waiting, expiresAt, router]);

  const { attempt } = payment;
  if (attempt?.reference) {
    return (
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-3 gap-2 rounded-control border border-white/80 bg-white/50 p-3 text-xs" aria-label="Referência de pagamento">
          <div>
            <dt className="text-ink-muted">Entidade</dt>
            <dd className="tabular text-sm font-bold text-ink">{attempt.reference.entity ?? "Por indicar"}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Referência</dt>
            <dd className="tabular text-sm font-bold text-ink">{attempt.reference.number}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Valor</dt>
            <dd className="tabular text-sm font-bold text-ink">{formatMoney(attempt.amount)}</dd>
          </div>
        </dl>
        <p className="text-[11px] leading-relaxed text-ink-subtle">
          Pague no Multicaixa Express, num ATM ou no internet banking, em Pagamentos por referência, até{" "}
          {DATE_TIME.format(deadline(expiresAt, attempt.reference.dueAt))}. Depois disso a referência expira. Assim que o pagamento
          for confirmado pela EasyPay, o plano fica disponível na hora, sem enviar comprovativos.
        </p>
      </div>
    );
  }

  if (!payment.reference) return <p className="text-[11px] leading-relaxed text-ink-subtle">{PAYMENTS_UNAVAILABLE}</p>;
  if (!canPay) return <p className="text-[11px] leading-relaxed text-ink-subtle">Só o proprietário da empresa pode pagar o pedido.</p>;
  return (
    <p className="text-[11px] leading-relaxed text-ink-subtle">
      Este pedido de {formatMoney(amount)} não tem referência de pagamento. Cancele-o e escolha o plano outra vez para gerar uma.
    </p>
  );
}
