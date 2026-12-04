import Decimal from "decimal.js";

/**
 * Aritmética monetária. Todos os valores circulam como strings decimais
 * ("1234.56") e só são convertidos em Decimal para calcular — nunca `number`.
 */
export const Money = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});
export type Money = Decimal;

export const ZERO = new Money(0);

/** Arredonda a 2 casas, meio-para-cima (regra única para UI, PDF e backend). */
export function round2(value: Decimal.Value): Money {
  return new Money(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Arredonda a 2 casas por excesso (para cima, em valores não negativos).
 * Regra da AGT para `taxContribution`: 23,144 → 23,15; 0,001844 → 0,01.
 */
export function roundUp2(value: Decimal.Value): Money {
  return new Money(value).toDecimalPlaces(2, Decimal.ROUND_UP);
}

const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

/**
 * Converte o texto escrito pelo utilizador num decimal canónico.
 * Aceita "1234,5", "1 234,50", "1.234,50" e "1234.50".
 * Devolve `null` quando o texto não é um número válido.
 */
export function parseDecimalInput(raw: string): string | null {
  let s = raw.trim().replace(/[\s  ]/g, "");
  if (s === "") return null;
  if (s.includes(",")) {
    // Formato pt: vírgula decimal; pontos só como separadores de milhares bem formados.
    // Rejeita formatos ingleses ("1,234.50") em vez de os ler 1000× errados.
    if (!/^-?(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(s)) return null;
    s = s.replace(/\./g, "").replace(",", ".");
  } else if ((s.match(/\./g) ?? []).length > 1) {
    // "1.234.567" — vários pontos: só aceite como milhares bem formados.
    if (!/^-?\d{1,3}(\.\d{3})+$/.test(s)) return null;
    s = s.replace(/\./g, "");
  }
  if (!DECIMAL_PATTERN.test(s)) return null;
  return new Money(s).toString();
}

/**
 * Ponto nos milhares e vírgula nas casas decimais: «1.234.567,89» (decidido pelo responsável a 03/12/2026, igual
 * na aplicação, nos PDFs e nos emails). Um número agrupado assim só serve para ler: num campo editável usa-se
 * `formatDecimalInput`, porque «1.234» sem vírgula seria lido como 1,234.
 */
const GROUP_SEPARATOR = ".";

/** Formata um decimal com 2 casas: "1.234.567,89". Determinístico em servidor e browser. */
export function formatDecimal(value: Decimal.Value, places = 2): string {
  const fixed = new Money(value).toFixed(places, Decimal.ROUND_HALF_UP);
  const negative = fixed.startsWith("-");
  const [int, frac] = (negative ? fixed.slice(1) : fixed).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
  return `${negative ? "-" : ""}${grouped}${frac ? `,${frac}` : ""}`;
}

/** Valor para um campo editável: vírgula decimal, sem milhares e sem zeros inúteis ("1234,5"). `parseDecimalInput` lê-o de volta. */
export function formatDecimalInput(value: Decimal.Value): string {
  return new Money(value).toFixed().replace(".", ",");
}

export type CurrencyCode = "AOA";

const CURRENCY_SYMBOL: Record<CurrencyCode, string> = { AOA: "Kz" };

/** "1.234,56 Kz" (espaço inseparável antes do símbolo). */
export function formatMoney(value: Decimal.Value, currency: CurrencyCode = "AOA"): string {
  return `${formatDecimal(value)} ${CURRENCY_SYMBOL[currency]}`;
}

/** Formata quantidades sem zeros inúteis: "40", "1,5". */
export function formatQuantity(value: Decimal.Value): string {
  const d = new Money(value);
  const places = Math.min(d.decimalPlaces(), 6);
  return formatDecimal(d, places);
}
