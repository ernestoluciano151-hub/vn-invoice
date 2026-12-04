import Decimal from "decimal.js";
import type { ProviderCharge } from "./provider.ts";

/**
 * Decide o que fazer com uma cobrança depois de a consultar no fornecedor.
 * O webhook nunca chega aqui directamente: primeiro reconsulta-se a API (R-10).
 * Não há caminho manual para `activate` (D-06).
 */
export type ExpectedPayment = {
  merchantTransactionId: string;
  /** Valor calculado no servidor a partir do contrato. */
  amount: string;
  currency: "AOA";
};

export type DiscrepancyReason =
  | "charge_not_found"
  | "transaction_mismatch"
  | "currency_mismatch"
  | "amount_mismatch"
  | "unknown_state";

export type VerificationOutcome =
  | { outcome: "activate" }
  | { outcome: "pending" }
  | { outcome: "failed" }
  | { outcome: "expired" }
  | { outcome: "discrepancy"; reason: DiscrepancyReason };

export function verifyProviderCharge(expected: ExpectedPayment, charge: ProviderCharge | null): VerificationOutcome {
  if (!charge) return { outcome: "discrepancy", reason: "charge_not_found" };
  if (charge.merchantTransactionId !== expected.merchantTransactionId) {
    return { outcome: "discrepancy", reason: "transaction_mismatch" };
  }
  if (charge.currency !== expected.currency) return { outcome: "discrepancy", reason: "currency_mismatch" };

  switch (charge.state) {
    case "pending":
      return { outcome: "pending" };
    case "failed":
      return { outcome: "failed" };
    case "expired":
      return { outcome: "expired" };
    case "unknown":
      return { outcome: "discrepancy", reason: "unknown_state" };
    case "paid":
      // O widget corre no browser: o valor pago pode ter sido alterado (R-11c). Vale o do servidor.
      return sameAmount(charge.amount, expected.amount)
        ? { outcome: "activate" }
        : { outcome: "discrepancy", reason: "amount_mismatch" };
  }
}

function sameAmount(a: string, b: string): boolean {
  try {
    return new Decimal(a).equals(new Decimal(b));
  } catch {
    return false;
  }
}
