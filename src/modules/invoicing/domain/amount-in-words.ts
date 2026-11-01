import { Money } from "./money.ts";

const UNITS = [
  "zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove",
  "dez", "onze", "doze", "treze", "catorze", "quinze", "dezasseis", "dezassete",
  "dezoito", "dezanove",
];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = [
  "", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos",
  "seiscentos", "setecentos", "oitocentos", "novecentos",
];

/** Maior inteiro suportado (escala longa: até 999 biliões…). */
export const MAX_WORDS_INTEGER = 999_999_999_999_999;

/** 0 < n < 1000 */
function below1000(n: number): string {
  if (n === 100) return "cem";
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]);
  if (rest) {
    if (rest < 20) parts.push(UNITS[rest]);
    else {
      const t = Math.floor(rest / 10);
      const u = rest % 10;
      parts.push(u ? `${TENS[t]} e ${UNITS[u]}` : TENS[t]);
    }
  }
  return parts.join(" e ");
}

/** "e" liga o último grupo quando é < 100 ou centena exacta. */
const joinsWithE = (v: number) => v < 100 || v % 100 === 0;

/** 0 < n < 1 000 000 — usado também para contar milhões ("mil e um milhões"). */
function below1e6(n: number): string {
  const t = Math.floor(n / 1000);
  const u = n % 1000;
  if (!t) return below1000(u);
  const thousands = t === 1 ? "mil" : `${below1000(t)} mil`;
  if (!u) return thousands;
  return `${thousands}${joinsWithE(u) ? " e " : " "}${below1000(u)}`;
}

/**
 * Inteiro não negativo por extenso, escala longa (português europeu/angolano):
 * 10^6 milhão, 10^9 mil milhões, 10^12 bilião.
 */
export function integerInWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_WORDS_INTEGER) {
    throw new RangeError("Valor fora do intervalo suportado");
  }
  if (n === 0) return UNITS[0];

  const billions = Math.floor(n / 1e12);
  const millions = Math.floor(n / 1e6) % 1e6;
  const thousands = Math.floor(n / 1000) % 1000;
  const units = n % 1000;

  const parts: { text: string; value: number }[] = [];
  if (billions) parts.push({ text: `${below1000(billions)} ${billions === 1 ? "bilião" : "biliões"}`, value: billions });
  if (millions) parts.push({ text: `${below1e6(millions)} ${millions === 1 ? "milhão" : "milhões"}`, value: millions % 1000 || millions });
  if (thousands) parts.push({ text: thousands === 1 ? "mil" : `${below1000(thousands)} mil`, value: thousands });
  if (units) parts.push({ text: below1000(units), value: units });

  return parts
    .map((p, idx) => (idx > 0 && idx === parts.length - 1 && joinsWithE(p.value) ? `e ${p.text}` : p.text))
    .join(" ");
}

/**
 * "Mil duzentos e trinta e quatro kwanzas e cinquenta cêntimos".
 * Devolve `null` (em vez de lançar erro) para valores fora do intervalo suportado,
 * para nunca partir a interface durante a renderização.
 */
export function kwanzaAmountInWords(value: string): string | null {
  const d = new Money(value).abs().toDecimalPlaces(2);
  if (d.floor().gt(MAX_WORDS_INTEGER)) return null;
  const kz = d.floor().toNumber();
  const cents = d.minus(d.floor()).times(100).toNumber();

  const parts: string[] = [];
  if (kz > 0 || cents === 0) {
    const words = integerInWords(kz);
    // "um milhão de kwanzas", "mil milhões de kwanzas", "dois biliões de kwanzas"
    const de = /(milhão|milhões|bilião|biliões)$/.test(words) ? " de" : "";
    parts.push(`${words}${de} ${kz === 1 ? "kwanza" : "kwanzas"}`);
  }
  if (cents > 0) parts.push(`${integerInWords(cents)} ${cents === 1 ? "cêntimo" : "cêntimos"}`);
  const text = parts.join(" e ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
