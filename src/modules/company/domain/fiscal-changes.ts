/**
 * Alterações ao perfil fiscal da empresa (decisões de 04/11/2026, §5). Puro, sem I/O.
 * Ficam no histórico o NIF, o nome, o regime de IVA e a taxa de IVA sugerida nos artigos: os dados que
 * identificam o contribuinte e o enquadramento. Moradas, contactos e textos dos documentos não entram.
 */
import type { CompanySettings } from "../types.ts";

export const FISCAL_FIELDS = ["taxId", "name", "vatRegime", "defaultTaxRuleId"] as const;
export type FiscalField = (typeof FISCAL_FIELDS)[number];
export type FiscalChange = { field: FiscalField; from: string; to: string };

type FiscalValues = Partial<Pick<CompanySettings, FiscalField>>;

function value(source: FiscalValues | null | undefined, field: FiscalField): string {
  const raw = source?.[field];
  return typeof raw === "string" ? raw.trim() : "";
}

/** O que mudou entre o perfil guardado e o novo. Uma empresa sem perfil começa vazia. */
export function fiscalChanges(previous: FiscalValues | null | undefined, next: FiscalValues): FiscalChange[] {
  return FISCAL_FIELDS.flatMap((field) => {
    const from = value(previous, field);
    const to = value(next, field);
    return from === to ? [] : [{ field, from, to }];
  });
}
