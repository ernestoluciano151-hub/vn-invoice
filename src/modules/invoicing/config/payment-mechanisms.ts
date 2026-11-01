/**
 * Meios de pagamento do recibo.
 *
 * As descrições são as que o FactPlus mostra (docs/benchmark/factplus.md,
 * observado em 01/11/2026). Os códigos seguem o campo `PaymentMechanism` do
 * SAF-T e NÃO foram observados: têm de ser confirmados com o XSD oficial do
 * SAF-T (AO) antes da exportação (P-LEG-04). Por agora só identificam o meio.
 */
export const PAYMENT_MECHANISMS = [
  { code: "TB", label: "Transferência bancária ou débito directo autorizado" },
  { code: "CC", label: "Cartão de crédito" },
  { code: "CD", label: "Cartão de débito" },
  { code: "CH", label: "Cheque bancário" },
  { code: "CO", label: "Cheque ou cartão oferta" },
  { code: "CS", label: "Compensação de saldos em conta corrente" },
  { code: "DE", label: "Dinheiro electrónico" },
  { code: "LC", label: "Letra comercial" },
  { code: "NU", label: "Numerário" },
  { code: "PR", label: "Permuta de bens" },
  { code: "CI", label: "Crédito documentário internacional" },
  { code: "OU", label: "Outros meios aqui não assinalados" },
] as const;

export type PaymentMechanismCode = (typeof PAYMENT_MECHANISMS)[number]["code"];

export function isPaymentMechanism(code: unknown): code is PaymentMechanismCode {
  return PAYMENT_MECHANISMS.some((m) => m.code === code);
}

export function paymentMechanismLabel(code: string): string {
  return PAYMENT_MECHANISMS.find((m) => m.code === code)?.label ?? code;
}
