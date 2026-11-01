import { checkApplicable } from "./catalog.ts";
import type { FiscalIssue, FiscalRule, IsoDate } from "./types.ts";

/**
 * Valida a configuração fiscal predefinida de um artigo para uma data.
 * O tratamento e o motivo são DECLARADOS pelo utilizador; o motor só verifica a
 * coerência (regra activa, motivo oficial existente e permitido). Na emissão,
 * o motor volta a validar no contexto do documento.
 *
 * `knownExemptionCodes`: códigos oficiais aceites (tabela AGT de isenções).
 */
export function validateItemFiscalConfig(
  catalog: readonly FiscalRule[],
  config: { ruleId: string | null; exemptionCode?: string | null },
  date: IsoDate,
  knownExemptionCodes?: ReadonlySet<string>,
): FiscalIssue[] {
  if (!config.ruleId) {
    return [{ code: "FE-RULE-NOT-FOUND", severity: "error", message: "Seleccione a taxa de IVA do item." }];
  }
  const check = checkApplicable(catalog, config.ruleId, date);
  if (!check.ok) return [check.issue];
  const rule = check.rule;
  const ref = { id: rule.id, version: rule.version };
  if (rule.requiresExemptionReason) {
    if (!config.exemptionCode) {
      return [{ code: "FE-EXEMPT-REASON-MISSING", severity: "error", message: "Seleccione o motivo de isenção.", rule: ref }];
    }
    if (knownExemptionCodes && !knownExemptionCodes.has(config.exemptionCode)) {
      return [{ code: "FE-EXEMPT-REASON-UNKNOWN", severity: "error", message: `Motivo de isenção desconhecido: ${config.exemptionCode}.`, rule: ref }];
    }
    return [];
  }
  if (config.exemptionCode) {
    return [
      {
        code: "FE-EXEMPT-REASON-NOT-ALLOWED",
        severity: "error",
        message: "O motivo de isenção só se aplica a itens isentos.",
        rule: ref,
      },
    ];
  }
  return [];
}
