/**
 * Regras comerciais das subscrições (docs/consolidacao/04 §5 e §6). Não são regras fiscais.
 */

/**
 * Dias de «pagamento em atraso» depois do fim do período pago, antes de expirar (D-13). Sem tolerância
 * (decidido pelo responsável a 04/12/2026, substitui os 7 dias de 03/11/2026): a conta pausa no fim do período
 * pago. O estado «past_due» fica no modelo, mas com 0 dias nunca chega a valer.
 */
export const GRACE_DAYS = 0;

/** Avisos antes do fim do trial, em dias (doc. 04 §5). */
export const TRIAL_NOTICE_DAYS = [15, 7, 3, 1] as const;

/** A faixa da app aparece a partir de quantos dias do fim do trial. */
export const TRIAL_BANNER_DAYS = 15;

/**
 * Avisos de renovação antes do fim do período pago, em dias (doc. 04 §6): 15 dias nos planos de 3 meses ou
 * mais; 7 no START, que é mensal (proposta). A faixa da app aparece a partir do primeiro.
 */
export const RENEWAL_NOTICE_DAYS = { MONTHLY: [7, 3, 1], LONGER: [15, 7, 3, 1] } as const;

export function renewalNoticeDays(duration: "MONTHLY" | "QUARTERLY" | "SEMIANNUAL" | "ANNUAL"): readonly number[] {
  return duration === "MONTHLY" ? RENEWAL_NOTICE_DAYS.MONTHLY : RENEWAL_NOTICE_DAYS.LONGER;
}

/**
 * Prazo de pagamento: a referência (entidade e referência) gera-se quando o cliente escolhe o plano e vale
 * 24 horas, a validade configurada no portal da EasyPay (indicada pelo responsável a 04/12/2026, substitui as
 * 72 horas de 04/11/2026); passado esse prazo expira, e o pedido com ela. Por agora só há pagamento por referência.
 */
export const PAYMENT_WINDOW_SECONDS = { REFERENCE: 24 * 60 * 60 } as const;

/**
 * Validade de um pedido por pagar, em horas: a da referência. Passado o prazo, o pedido é cancelado sozinho
 * (fica «expirado») e o desconto dos dias volta a contar-se.
 */
export const ORDER_VALID_HOURS = PAYMENT_WINDOW_SECONDS.REFERENCE / 3600;

/**
 * Margem para confirmar um pagamento feito perto do fim do prazo. A AppyPay só aceita pagar uma referência
 * dentro da validade dela, por isso um pagamento que ela dá como feito chegou a tempo, mesmo que o aviso ou a
 * reconsulta só cheguem depois. Durante a margem o pedido ainda não expira e a tentativa é consultada outra vez.
 */
export const SETTLEMENT_GRACE_MINUTES = 15;

/** Percentagens permitidas nos códigos promocionais (decididas pelo responsável a 03/11/2026). */
export const PROMO_PERCENTS = [10, 15, 25, 30] as const;
