/**
 * Alterações ao perfil fiscal da empresa (decisões de 04/11/2026, §5). Puro, sem I/O.
 * Ficam no histórico o NIF, o nome, o regime de IVA e a taxa de IVA sugerida nos artigos: os dados que
 * identificam o contribuinte e o enquadramento. Moradas, contactos e textos dos documentos não entram.
 */
import { VAT_REGIMES, type CompanySettings } from "../types.ts";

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

// ------------------------------------------------------------------------------------------------
// Leitura do histórico (Configurações › Empresa)
// ------------------------------------------------------------------------------------------------

export const FISCAL_FIELD_LABELS: Record<FiscalField, string> = {
  taxId: "NIF",
  name: "Nome da empresa",
  vatRegime: "Regime de IVA",
  defaultTaxRuleId: "Taxa sugerida nos itens novos",
};

/** O que vem da base é JSON: só se mostra o que tem a forma gravada por `fiscalChanges`. */
export function isFiscalChangeList(v: unknown): v is FiscalChange[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every(
      (c) =>
        typeof c === "object" &&
        c !== null &&
        (FISCAL_FIELDS as readonly string[]).includes((c as FiscalChange).field) &&
        typeof (c as FiscalChange).from === "string" &&
        typeof (c as FiscalChange).to === "string",
    )
  );
}

/** Uma linha do histórico em texto para pessoas. `null` quer dizer que o campo estava (ou ficou) vazio. */
export type FiscalChangeLine = { field: FiscalField; label: string; from: string | null; to: string | null };

/**
 * Traduz os valores guardados (identificadores) para o que a pessoa escolheu no ecrã. Um valor que já não se
 * reconhece aparece tal como foi guardado: o histórico nunca esconde o que lá está.
 */
export function describeFiscalChange(change: FiscalChange, ruleLabel: (ruleId: string) => string | undefined): FiscalChangeLine {
  const show = (raw: string): string | null => {
    if (!raw) return null;
    if (change.field === "vatRegime") return VAT_REGIMES.find((r) => r.id === raw)?.label ?? raw;
    if (change.field === "defaultTaxRuleId") return ruleLabel(raw) ?? raw;
    return raw;
  };
  return { field: change.field, label: FISCAL_FIELD_LABELS[change.field], from: show(change.from), to: show(change.to) };
}
