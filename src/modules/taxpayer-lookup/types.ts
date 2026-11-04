/**
 * Consulta de contribuinte pelo NIF (P-AGT-15).
 *
 * Os textos vêm tal como o Portal do Contribuinte os mostra. Nenhum é
 * traduzido para regras fiscais: o regime de IVA do portal serve de referência
 * e é o utilizador quem escolhe o regime da empresa.
 */
export type TaxpayerInfo = {
  taxId: string;
  name: string;
  /** Ex.: "COLECTIVO - Empresa". */
  kind: string;
  /** Ex.: "Activo". */
  status: string;
  /** Ex.: "Não". */
  defaulting: string;
  /** Ex.: "Sem actividade em IVA (Não factura IVA)". */
  vatRegime: string;
  /** Ex.: "Residente Fiscal". */
  residence: string;
  source: "portal-contribuinte";
  fetchedAt: string;
};

/** `not_allowed`: sem sessão, sem empresa, conta pausada ou papel sem fichas para preencher. */
export type TaxpayerLookupErrorCode = "invalid" | "not_allowed" | "not_found" | "busy" | "unavailable";

export type TaxpayerLookup =
  | { ok: true; taxpayer: TaxpayerInfo; cached: boolean }
  | { ok: false; code: TaxpayerLookupErrorCode; reason: string };
