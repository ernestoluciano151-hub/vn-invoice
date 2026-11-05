// Pedidos de plano (doc. 04 §6, decidido a 03/11/2026): upgrade imediato com os dias que faltam em desconto,
// mudança para menos na renovação, preço do dia, códigos promocionais que nunca se juntam ao upgrade.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_MESSAGES,
  addMonths,
  contractPeriod,
  effectiveOrderStatus,
  isUpgrade,
  normalizePromoCode,
  orderExpiresAt,
  orderKind,
  promoRefusal,
  quoteOrder,
  remainingDaysDiscount,
  type CurrentContract,
  type PromoRule,
} from "../../src/modules/subscriptions/domain/orders.ts";
import { SUBSCRIPTION_SUSPENDED } from "../../src/modules/subscriptions/domain/messages.ts";

const DAY = 86_400_000;
const NOW = new Date("2026-11-03T10:00:00.000Z");

const contract = (over: Partial<CurrentContract> = {}): CurrentContract => ({
  id: "c1",
  planCode: "PRO",
  duration: "QUARTERLY",
  startsAt: new Date(NOW.getTime() - 30 * DAY),
  endsAt: new Date(NOW.getTime() + 62 * DAY),
  paidAmount: "24000.00",
  ...over,
});

const promo = (over: Partial<PromoRule> = {}): PromoRule => ({
  id: "p1",
  code: "BEMVINDO15",
  percent: 15,
  validFrom: new Date(NOW.getTime() - DAY),
  validUntil: new Date(NOW.getTime() + 30 * DAY),
  maxUses: 10,
  maxUsesPerTenant: 1,
  firstPurchaseOnly: false,
  planCodes: ["START", "ESSENCIAL", "PRO", "MAX"],
  durations: ["MONTHLY", "QUARTERLY", "SEMIANNUAL", "ANNUAL"],
  active: true,
  ...over,
});

describe("tipo de pedido", () => {
  const kind = (status: Parameters<typeof orderKind>[0]["status"], current: CurrentContract | null, planCode: "START" | "ESSENCIAL" | "PRO" | "MAX" | "ENTERPRISE", duration: "MONTHLY" | "QUARTERLY" | "SEMIANNUAL" | "ANNUAL") => {
    const r = orderKind({ status, current, target: { planCode, duration } });
    return r.ok ? r.kind : r.error;
  };

  test("sem contrato em vigor (trial ou conta pausada) é uma compra", () => {
    assert.equal(kind("trialing", null, "PRO", "QUARTERLY"), "purchase");
    assert.equal(kind("expired", contract(), "START", "MONTHLY"), "purchase");
  });

  test("com o período a decorrer: nível ou meses acima é upgrade; o mesmo plano ou menos é renovação", () => {
    const current = contract({ planCode: "PRO", duration: "SEMIANNUAL" });
    assert.equal(kind("active", current, "MAX", "SEMIANNUAL"), "upgrade");
    assert.equal(kind("active", current, "MAX", "ANNUAL"), "upgrade");
    assert.equal(kind("active", current, "PRO", "ANNUAL"), "upgrade", "mais meses no mesmo nível conta como upgrade imediato");
    assert.equal(kind("active", current, "PRO", "SEMIANNUAL"), "renewal");
    assert.equal(kind("active", current, "ESSENCIAL", "SEMIANNUAL"), "renewal", "nível abaixo fica para a renovação");
    assert.equal(kind("active", current, "PRO", "QUARTERLY"), "renewal", "menos meses fica para a renovação");
    assert.equal(kind("active", current, "MAX", "QUARTERLY"), "renewal", "nível acima com menos meses fica para a renovação");
    assert.equal(kind("cancelled", current, "MAX", "ANNUAL"), "upgrade");
  });

  test("em atraso só há renovação; suspensa e ENTERPRISE não se pedem na app", () => {
    assert.equal(kind("past_due", contract(), "MAX", "ANNUAL"), "renewal");
    assert.equal(kind("suspended", contract(), "MAX", "ANNUAL"), SUBSCRIPTION_SUSPENDED);
    assert.equal(kind("trialing", null, "ENTERPRISE", "ANNUAL"), ORDER_MESSAGES.enterprise);
  });

  test("do START mensal para qualquer plano de 3 meses ou mais é upgrade", () => {
    assert.equal(isUpgrade({ planCode: "START", duration: "MONTHLY" }, { planCode: "ESSENCIAL", duration: "QUARTERLY" }), true);
    assert.equal(isUpgrade({ planCode: "START", duration: "MONTHLY" }, { planCode: "START", duration: "MONTHLY" }), false);
  });
});

describe("os dias que faltam convertem-se em desconto", () => {
  test("valor pago × dias que faltam ÷ dias do contrato, arredondado aos Kz para baixo", () => {
    // 92 dias de contrato, 62 por usar: 24000 × 62 / 92 = 16173,91… → 16173
    const r = remainingDaysDiscount(contract(), NOW);
    assert.deepEqual(r, { remainingDays: 62, totalDays: 92, amount: "16173.00" });
  });

  test("só dias inteiros contam; no último dia ou depois do fim o desconto é zero", () => {
    const c = contract();
    assert.equal(remainingDaysDiscount(c, new Date(c.endsAt.getTime() - 12 * 3_600_000)).remainingDays, 0);
    assert.equal(remainingDaysDiscount(c, new Date(c.endsAt.getTime() + DAY)).amount, "0.00");
    assert.equal(remainingDaysDiscount(c, c.startsAt).amount, "24000.00", "no primeiro instante, o desconto é o valor pago");
  });

  test("conta o valor efectivamente pago (com o desconto que teve), não o preço de tabela", () => {
    const r = remainingDaysDiscount(contract({ paidAmount: "20400.00" }), NOW);
    assert.equal(r.amount, "13747.00"); // 20400 × 62 / 92 = 13747,82…
  });
});

describe("códigos promocionais", () => {
  const ctx = { now: NOW, kind: "purchase" as const, planCode: "PRO" as const, duration: "QUARTERLY" as const, firstPurchase: true, uses: 0, usesByTenant: 0 };

  test("normaliza o que a pessoa escreve", () => {
    assert.equal(normalizePromoCode("  bem vindo15 "), "BEMVINDO15");
    assert.equal(normalizePromoCode(42), "");
  });

  test("válido dentro do prazo, para o plano e a duração do código", () => {
    assert.equal(promoRefusal(promo(), ctx), null);
  });

  test("recusas: inexistente, inactivo, fora do prazo, percentagem não permitida", () => {
    assert.equal(promoRefusal(null, ctx), ORDER_MESSAGES.promoInvalid);
    assert.equal(promoRefusal(promo({ active: false }), ctx), ORDER_MESSAGES.promoInvalid);
    assert.equal(promoRefusal(promo({ validFrom: new Date(NOW.getTime() + 1) }), ctx), ORDER_MESSAGES.promoInvalid);
    assert.equal(promoRefusal(promo({ validUntil: NOW }), ctx), ORDER_MESSAGES.promoInvalid);
    assert.equal(promoRefusal(promo({ percent: 20 }), ctx), ORDER_MESSAGES.promoInvalid);
  });

  test("nada se acumula: no upgrade não há código", () => {
    assert.equal(promoRefusal(promo(), { ...ctx, kind: "upgrade" }), ORDER_MESSAGES.promoWithUpgrade);
  });

  test("elegibilidade, primeira compra e limites de utilização", () => {
    assert.equal(promoRefusal(promo({ planCodes: ["START"] }), ctx), ORDER_MESSAGES.promoNotEligible);
    assert.equal(promoRefusal(promo({ durations: ["ANNUAL"] }), ctx), ORDER_MESSAGES.promoNotEligible);
    assert.equal(promoRefusal(promo({ firstPurchaseOnly: true }), { ...ctx, firstPurchase: false }), ORDER_MESSAGES.promoFirstPurchase);
    assert.equal(promoRefusal(promo({ firstPurchaseOnly: true }), ctx), null);
    assert.equal(promoRefusal(promo(), { ...ctx, usesByTenant: 1 }), ORDER_MESSAGES.promoUsedByTenant);
    assert.equal(promoRefusal(promo({ maxUses: 3 }), { ...ctx, uses: 3 }), ORDER_MESSAGES.promoExhausted);
  });
});

describe("valor do pedido", () => {
  test("compra com código: preço do dia menos a percentagem, aos Kz para baixo", () => {
    const r = quoteOrder({ kind: "purchase", status: "trialing", planCode: "PRO", duration: "QUARTERLY", price: "24000.00", current: null, promo: promo(), now: NOW });
    assert.ok(r.ok);
    assert.equal(r.quote.promoDiscount, "3600.00");
    assert.equal(r.quote.amountDue, "20400.00");
    assert.equal(r.quote.daysDiscount, "0.00");
    assert.equal(r.quote.startsOn, "payment", "pagar no trial passa logo para o plano");
    assert.equal(r.quote.currentContractId, null);
  });

  test("upgrade: só o desconto dos dias que faltam, começa no pagamento e guarda o contrato que fica para trás", () => {
    const r = quoteOrder({ kind: "upgrade", status: "active", planCode: "MAX", duration: "ANNUAL", price: "108000.00", current: contract(), promo: null, now: NOW });
    assert.ok(r.ok);
    assert.equal(r.quote.daysDiscount, "16173.00");
    assert.equal(r.quote.amountDue, "91827.00");
    assert.equal(r.quote.startsOn, "payment");
    assert.equal(r.quote.currentContractId, "c1");
    assert.equal(r.quote.promo, null);
  });

  test("renovação começa no fim do período; desconto maior do que o preço não se calcula sozinho", () => {
    const r = quoteOrder({ kind: "renewal", status: "active", planCode: "START", duration: "MONTHLY", price: "6500.00", current: contract(), promo: null, now: NOW });
    assert.ok(r.ok);
    assert.equal(r.quote.startsOn, "period_end");
    const big = quoteOrder({ kind: "upgrade", status: "active", planCode: "MAX", duration: "QUARTERLY", price: "10000.00", current: contract({ paidAmount: "86400.00", duration: "QUARTERLY" }), promo: null, now: NOW });
    assert.deepEqual(big, { ok: false, error: ORDER_MESSAGES.cannotQuote });
  });
});

describe("prazos e períodos", () => {
  test("todos os pedidos esperam 72 horas, o prazo da referência; a renovação nunca passa do dia em que a conta pausa", () => {
    const H72 = 72 * 3_600_000;
    assert.equal(orderExpiresAt("purchase", NOW, null).getTime(), NOW.getTime() + H72);
    assert.equal(orderExpiresAt("upgrade", NOW, new Date("2026-12-01T00:00:00.000Z")).getTime(), NOW.getTime() + H72);
    assert.equal(orderExpiresAt("renewal", NOW, new Date("2026-12-01T00:00:00.000Z")).getTime(), NOW.getTime() + H72);
    // O período acaba amanhã: a conta pausa 7 dias depois, ainda depois das 72 horas.
    const soon = new Date(NOW.getTime() + 24 * 3_600_000);
    assert.equal(orderExpiresAt("renewal", NOW, soon).getTime(), NOW.getTime() + H72);
    // O período acabou há 6 dias e meio: a conta pausa daqui a 12 horas, antes das 72.
    const ended = new Date(NOW.getTime() - (6 * 24 + 12) * 3_600_000);
    assert.equal(orderExpiresAt("renewal", NOW, ended).getTime(), NOW.getTime() + 12 * 3_600_000);
    assert.equal(effectiveOrderStatus({ status: "pending", expiresAt: NOW }, NOW), "expired");
    assert.equal(effectiveOrderStatus({ status: "pending", expiresAt: new Date(NOW.getTime() + 1) }, NOW), "pending");
  });

  test("período do contrato que nasce do pagamento: compra e upgrade no pagamento (o trial termina), renovação no fim do actual", () => {
    const paidAt = NOW;
    const periodEndsAt = new Date("2027-01-15T00:00:00.000Z");
    assert.deepEqual(contractPeriod({ kind: "purchase", duration: "QUARTERLY", paidAt, periodEndsAt: null }), {
      startsAt: paidAt,
      endsAt: new Date("2027-02-03T10:00:00.000Z"),
    });
    assert.equal(contractPeriod({ kind: "renewal", duration: "MONTHLY", paidAt, periodEndsAt }).startsAt, periodEndsAt);
    assert.deepEqual(contractPeriod({ kind: "upgrade", duration: "ANNUAL", paidAt, periodEndsAt }), {
      startsAt: paidAt,
      endsAt: new Date("2027-11-03T10:00:00.000Z"),
    });
  });

  test("meses de calendário: o fim do mês fica no último dia do mês de chegada", () => {
    assert.equal(addMonths(new Date("2027-01-31T12:00:00.000Z"), 1).toISOString(), "2027-02-28T12:00:00.000Z");
    assert.equal(addMonths(new Date("2028-01-31T12:00:00.000Z"), 1).toISOString(), "2028-02-29T12:00:00.000Z");
    assert.equal(addMonths(new Date("2026-11-30T00:00:00.000Z"), 3).toISOString(), "2027-02-28T00:00:00.000Z");
  });
});
