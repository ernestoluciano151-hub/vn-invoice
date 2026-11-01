/**
 * Regras de apresentação do resultado da consulta de NIF (cliente e servidor).
 */
import { VAT_REGIMES, type VatRegime } from "../../company/types.ts";

/** NIF genérico do consumidor final: nunca é consultado. */
const CONSUMER_FINAL_TAX_ID = "999999999";
const TAX_ID = /^[A-Za-z0-9-]{1,50}$/; // mesmo limite do customerTaxID AGT

export function normalizeTaxId(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isLookupableTaxId(raw: string): boolean {
  const taxId = normalizeTaxId(raw);
  return TAX_ID.test(taxId) && taxId !== CONSUMER_FINAL_TAX_ID;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Só sugere um regime quando o texto do portal é exactamente o nome de um dos
 * regimes da aplicação (ex.: "Regime Geral"). Qualquer outro texto, como
 * "Sem actividade em IVA", fica sem correspondência: não se deduz regime.
 */
export function matchVatRegime(portalText: string): VatRegime | null {
  const text = fold(portalText);
  return VAT_REGIMES.find((r) => fold(r.label) === text)?.id ?? null;
}

export function isActiveTaxpayer(status: string): boolean {
  return fold(status) === "activo";
}
