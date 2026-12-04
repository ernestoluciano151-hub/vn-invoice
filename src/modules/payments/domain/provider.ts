/**
 * Contrato entre o domínio de pagamentos e um fornecedor (hoje só a EasyPay, D-06).
 * O domínio não conhece a API do fornecedor: cada implementação traduz para estes tipos.
 * Ver docs/consolidacao/05-servicos-externos.md §9.
 */

/**
 * Estado interno de uma cobrança. `expired`: referência que passou o prazo sem ser paga. `unknown` nunca activa
 * nada e vai para revisão.
 */
export type ProviderChargeState = "pending" | "paid" | "failed" | "expired" | "unknown";

export type ProviderReference = {
  number: string;
  entity: string | null;
  /** Data-limite devolvida pelo fornecedor (ISO 8601). */
  dueDate: string | null;
};

export type ProviderCharge = {
  providerChargeId: string;
  merchantTransactionId: string;
  /** Valor em string canónica (decimal.js), nunca `number`. */
  amount: string;
  currency: string;
  state: ProviderChargeState;
  reference: ProviderReference | null;
  /** Comissão cobrada pelo fornecedor, quando a devolve. */
  feeAmount: string | null;
};

export type CreateReferenceChargeInput = {
  merchantTransactionId: string;
  amount: string;
  description: string;
};

export interface PaymentProvider {
  readonly name: string;
  /** Cria uma cobrança por referência. Chamada repetida com o mesmo `merchantTransactionId` não cria outra. */
  createReferenceCharge(input: CreateReferenceChargeInput): Promise<ProviderCharge>;
  /** Consulta a cobrança no fornecedor. É a única fonte que pode levar a uma activação. */
  getCharge(providerChargeId: string): Promise<ProviderCharge | null>;
}
