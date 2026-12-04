// Conciliação diária (doc. 03 §3.2, doc. 05 §9 regra 5): a comparação, o dia de Luanda e o CSV.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ProviderCharge } from "../../src/modules/payments/domain/provider.ts";
import { csvCell, luandaDay, reconcileCharge, shouldRunToday, toCsv } from "../../src/modules/payments/domain/reconcile.ts";

const charge = (over: Partial<ProviderCharge> = {}): ProviderCharge => ({
  providerChargeId: "c-1",
  merchantTransactionId: "VN1234567890ABC",
  amount: "15000.00",
  currency: "AOA",
  state: "paid",
  reference: null,
  feeAmount: "150.00",
  ...over,
});
const ours = (status: string, amount = "15000") => ({ merchantTransactionId: "VN1234567890ABC", status, amount });

describe("conciliação: comparação de uma cobrança", () => {
  test("estados iguais e o mesmo valor batem certo, com qualquer escrita do valor", () => {
    assert.deepEqual(reconcileCharge(ours("paid", "15000.0"), charge()), { result: "match" });
    assert.deepEqual(reconcileCharge(ours("pending"), charge({ state: "pending" })), { result: "match" });
    assert.deepEqual(reconcileCharge(ours("failed"), charge({ state: "failed" })), { result: "match" });
    assert.deepEqual(reconcileCharge(ours("expired"), charge({ state: "pending" })), { result: "match" });
    assert.deepEqual(reconcileCharge(ours("expired"), charge({ state: "failed" })), { result: "match" });
    assert.deepEqual(reconcileCharge(ours("expired"), charge({ state: "expired" })), { result: "match" });
  });

  test("cada diferença tem o seu nome", () => {
    const kind = (o: ReturnType<typeof ours>, c: ProviderCharge | null) => {
      const r = reconcileCharge(o, c);
      return r.result === "difference" ? r.kind : "match";
    };
    assert.equal(kind(ours("paid"), null), "missing_at_provider");
    assert.equal(kind(ours("paid"), charge({ merchantTransactionId: "OUTRO" })), "transaction_mismatch");
    assert.equal(kind(ours("paid"), charge({ currency: "USD" })), "currency_mismatch");
    assert.equal(kind(ours("paid"), charge({ amount: "14999.99" })), "amount_mismatch");
    assert.equal(kind(ours("pending"), charge()), "paid_not_recorded");
    assert.equal(kind(ours("expired"), charge()), "paid_not_recorded");
    assert.equal(kind(ours("paid"), charge({ state: "pending" })), "recorded_not_paid");
    assert.equal(kind(ours("pending"), charge({ state: "failed" })), "state_mismatch");
    assert.equal(kind(ours("pending"), charge({ state: "expired" })), "state_mismatch");
    assert.equal(kind(ours("paid"), charge({ state: "expired" })), "recorded_not_paid");
    assert.equal(kind(ours("pending"), charge({ state: "unknown" })), "unknown_state");
    assert.equal(kind(ours("discrepancy"), charge()), "under_review");
  });
});

describe("conciliação: quando corre", () => {
  test("o dia é o de Luanda (UTC+1) e a volta só começa às 6h", () => {
    assert.equal(luandaDay(new Date("2026-11-04T23:30:00Z")), "2026-11-05");
    assert.equal(shouldRunToday(new Date("2026-11-05T04:59:00Z"), "2026-11-04"), false); // 5h59 em Luanda
    assert.equal(shouldRunToday(new Date("2026-11-05T05:00:00Z"), "2026-11-04"), true); // 6h00
    assert.equal(shouldRunToday(new Date("2026-11-05T05:00:00Z"), "2026-11-05"), false); // já correu hoje
    assert.equal(shouldRunToday(new Date("2026-11-05T12:00:00Z"), null), true);
  });
});

describe("conciliação: CSV", () => {
  test("aspas, ponto e vírgula, CRLF e BOM", () => {
    assert.equal(toCsv([["a", 'diz "olá"'], ["1;2", null]]), '﻿"a";"diz ""olá"""\r\n"1;2";""\r\n');
  });

  test("um texto que parece fórmula não é executado pela folha de cálculo", () => {
    for (const evil of ["=HYPERLINK(\"x\")", "+1", "-2+3", "@SUM(A1)", "\tx", "\rx"]) {
      assert.match(csvCell(evil), /^"'/, evil);
    }
    assert.equal(csvCell("15000.00"), '"15000.00"');
  });
});
