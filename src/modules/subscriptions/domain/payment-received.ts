/**
 * Email «Pagamento recebido» (texto aprovado pelo responsável a 03/12/2026, só para o proprietário da empresa).
 * Sai uma vez por pagamento confirmado pela EasyPay e verificado na API. Confirma o pagamento; não é uma factura.
 * `{empresa}` é substituído pelo nome da empresa no modelo do email. Horas e datas na hora de Luanda.
 */
import type { NoticeMessage } from "./notice-messages.ts";

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Luanda" });
const TIME = new Intl.DateTimeFormat("pt-AO", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Africa/Luanda" });

export const DURATION_LABELS: Record<string, string> = {
  MONTHLY: "1 mês",
  QUARTERLY: "3 meses",
  SEMIANNUAL: "6 meses",
  ANNUAL: "12 meses",
};

export type PaymentReceivedInput = {
  planName: string;
  duration: string;
  /** Valor pago, já formatado (ex.: «6 500,00 Kz»). */
  amount: string;
  paidAt: Date;
  startsAt: Date;
  endsAt: Date;
  reference: { entity: string | null; number: string } | null;
};

export const PAYMENT_RECEIVED_NOT_INVOICE = "Este email confirma o pagamento e não substitui a factura.";

export function paymentReceivedMessage(input: PaymentReceivedInput): Omit<NoticeMessage, "approved"> {
  const plan = `${input.planName} (${DURATION_LABELS[input.duration] ?? input.duration})`;
  const received = `Recebemos o pagamento de ${input.amount} de {empresa} no VN INVOICE, feito a ${DATE.format(input.paidAt)} às ${TIME.format(input.paidAt)}.`;
  const startsLater = input.startsAt.getTime() > input.paidAt.getTime();
  const period = startsLater
    ? `O plano ${plan} começa a ${DATE.format(input.startsAt)}, quando o período actual terminar, e fica pago até ${DATE.format(input.endsAt)}. Até lá, tudo continua como está. Não precisa de enviar comprovativos.`
    : `O plano ${plan} já está activo e está pago até ${DATE.format(input.endsAt)}. Não precisa de enviar comprovativos.`;
  const reference = input.reference
    ? [input.reference.entity ? `Referência paga: entidade ${input.reference.entity}, referência ${input.reference.number}.` : `Referência paga: ${input.reference.number}.`]
    : [];
  return {
    subject: startsLater ? "Pagamento recebido: subscrição de {empresa} renovada" : `Pagamento recebido: plano ${input.planName} de {empresa} activo`,
    paragraphs: [received, period, ...reference, PAYMENT_RECEIVED_NOT_INVOICE],
  };
}
