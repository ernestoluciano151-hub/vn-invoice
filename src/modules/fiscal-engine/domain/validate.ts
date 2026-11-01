import { checkApplicable } from "./catalog.ts";
import type { FiscalIssue, FiscalRule, IsoDate } from "./types.ts";

/**
 * Valida a configuração fiscal predefinida de um artigo para uma data.
 * Não decide o tratamento final — na emissão o motor volta a validar no contexto.
 */
export function validateItemFiscalConfig(
  catalog: readonly FiscalRule[],
  config: { ruleId: string | null; exemptionCode?: string | null },
  date: IsoDate,
): FiscalIssue[] {
  if (!config.ruleId) {
    return [{ code: "FE-RULE-NOT-FOUND", severity: "error", message: "O artigo não tem tratamento fiscal configurado." }];
  }
  const check = checkApplicable(catalog, config.ruleId, date);
  if (!check.ok) return [check.issue];
  const issues: FiscalIssue[] = [];
  if (check.rule.requiresExemptionReason && !config.exemptionCode) {
    issues.push({
      code: "FE-EXEMPT-REASON-MISSING",
      severity: "error",
      message: "Tratamento isento sem motivo de isenção.",
      rule: { id: check.rule.id, version: check.rule.version },
    });
  }
  return issues;
}
