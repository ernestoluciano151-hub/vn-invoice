import type { FiscalIssue, FiscalRule, IsoDate } from "./types.ts";

/** Uma regra está em vigor na data se validFrom ≤ data ≤ validTo (validTo nulo = sem fim). */
export function isInValidity(rule: FiscalRule, date: IsoDate): boolean {
  return rule.validFrom <= date && (rule.validTo === null || date <= rule.validTo);
}

/**
 * Versão aplicável de uma regra numa data: a de maior versão em vigor nessa data,
 * independentemente do estado (o estado é avaliado em `checkApplicable`).
 */
export function findRuleVersion(catalog: readonly FiscalRule[], id: string, date: IsoDate): FiscalRule | undefined {
  return catalog
    .filter((r) => r.id === id && isInValidity(r, date))
    .sort((a, b) => b.version - a.version)[0];
}

export type Applicability =
  | { ok: true; rule: FiscalRule }
  | { ok: false; rule?: FiscalRule; issue: Omit<FiscalIssue, "lineKey"> };

/**
 * Decide se uma regra pode ser aplicada automaticamente.
 * Só `active` (ou `confirmed`, quando explicitamente em simulação) e dentro da vigência.
 */
export function checkApplicable(
  catalog: readonly FiscalRule[],
  id: string,
  date: IsoDate,
  simulateConfirmed = false,
): Applicability {
  const versions = catalog.filter((r) => r.id === id);
  if (versions.length === 0) {
    return { ok: false, issue: { code: "FE-RULE-NOT-FOUND", severity: "error", message: `Regra fiscal desconhecida: ${id}.` } };
  }
  const rule = findRuleVersion(catalog, id, date);
  if (!rule) {
    return {
      ok: false,
      issue: { code: "FE-RULE-OUT-OF-VALIDITY", severity: "error", message: `A regra ${id} não está em vigor em ${date}.` },
    };
  }
  const allowed = rule.status === "active" || (simulateConfirmed && rule.status === "confirmed");
  if (!allowed) {
    return {
      ok: false,
      rule,
      issue: {
        code: "FE-RULE-NOT-ACTIVE",
        severity: "error",
        message: `A regra ${id} v${rule.version} está no estado "${rule.status}" e não pode ser aplicada.`,
        rule: { id: rule.id, version: rule.version },
      },
    };
  }
  if (rule.origin === "legal" && !rule.legalBasis) {
    return {
      ok: false,
      rule,
      issue: { code: "FE-LEGAL-BASIS-MISSING", severity: "error", message: `A regra ${id} não tem base legal registada.` },
    };
  }
  return { ok: true, rule };
}

/** Regras aplicáveis automaticamente numa data (para listar opções na UI). */
export function applicableRules(catalog: readonly FiscalRule[], date: IsoDate): FiscalRule[] {
  const ids = [...new Set(catalog.map((r) => r.id))];
  return ids
    .map((id) => checkApplicable(catalog, id, date))
    .filter((a): a is { ok: true; rule: FiscalRule } => a.ok)
    .map((a) => a.rule);
}
