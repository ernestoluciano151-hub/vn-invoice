/**
 * Moedas da EQUIVALÊNCIA informativa (decisão do responsável, 01/11/2026). Nunca
 * são a moeda do documento: a factura é sempre em kwanzas. Só na factura global.
 */
export const FOREIGN_CURRENCIES = [
  { code: "USD", label: "Dólar americano (USD)" },
  { code: "EUR", label: "Euro (EUR)" },
] as const;

export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number]["code"];
export type DocumentCurrency = "AOA" | ForeignCurrency;

export function isForeignCurrency(v: unknown): v is ForeignCurrency {
  return FOREIGN_CURRENCIES.some((c) => c.code === v);
}

/**
 * Taxa de câmbio usada num documento. Fica GRAVADA no documento na emissão e
 * nunca é recalculada depois (o câmbio muda; o documento emitido não).
 */
export type ExchangeRate = {
  currency: ForeignCurrency;
  /** Kwanzas por 1 unidade da moeda estrangeira, como texto decimal. */
  rate: string;
  /** Data a que a taxa se refere (publicação BNA), AAAA-MM-DD. */
  rateDate: string;
  /** "sell" = taxa de referência de VENDA do BNA (CIVA art. 17.º, n.º 8). */
  kind: "sell";
  source: "BNA" | "manual";
  /** Momento em que o sistema obteve a taxa (ISO). */
  fetchedAt: string;
};
