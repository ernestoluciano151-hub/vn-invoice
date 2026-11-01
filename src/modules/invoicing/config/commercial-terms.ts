/** Meios de pagamento indicados no documento (informativos; não processam pagamentos). */
export const PAYMENT_METHODS = [
  { id: "bank_transfer", label: "Transferência bancária" },
  { id: "multicaixa_reference", label: "Referência Multicaixa" },
  { id: "card_tpa", label: "Cartão (TPA)" },
  { id: "cash", label: "Numerário" },
  { id: "other", label: "Outro" },
] as const;

export type PaymentMethodId = (typeof PAYMENT_METHODS)[number]["id"];

/** Condições de pagamento. `days: null` = data de vencimento escolhida manualmente. */
export const PAYMENT_TERMS = [
  { id: "immediate", label: "Pronto pagamento", days: 0 },
  { id: "net15", label: "15 dias", days: 15 },
  { id: "net30", label: "30 dias", days: 30 },
  { id: "net45", label: "45 dias", days: 45 },
  { id: "net60", label: "60 dias", days: 60 },
  { id: "net90", label: "90 dias", days: 90 },
  { id: "custom", label: "Data personalizada", days: null },
] as const;

export type PaymentTermId = (typeof PAYMENT_TERMS)[number]["id"];

/** Data ISO (AAAA-MM-DD) que existe no calendário — rejeita "2026-02-30". */
export function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Soma dias a uma data ISO (AAAA-MM-DD) sem depender do fuso horário local. */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** "2026-10-29" → "29/10/2026" */
export function formatDateIso(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Data de hoje (AAAA-MM-DD) no fuso de Luanda. */
export function todayInLuanda(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(now);
}
