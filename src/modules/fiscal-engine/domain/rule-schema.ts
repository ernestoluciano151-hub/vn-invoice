/**
 * Validação do modelo alargado das regras fiscais (doc. 06 §4, Fase 9, decisão D-31).
 * Puro, sem I/O. Recusa uma regra mal formada antes de ela ser guardada (catálogo ou `fiscal_rule_versions`).
 *
 * As condições são VALIDADAS aqui e NUNCA avaliadas pelo cálculo (`calculate.ts` não as lê): nenhuma regra
 * passa a aplicar-se por causa delas. Os valores de cada facto não são inventados pelo código; só se
 * confirma a forma e, para os motivos de isenção, que o código existe na tabela oficial da AGT.
 */
import { findExemptionReason } from "../catalog/agt-exemption-reasons.ts";
import {
  CONDITION_FACTS,
  type ConditionFact,
  type FiscalRule,
  type FiscalRuleCondition,
  type FiscalRuleStatus,
  type LegalReference,
} from "./types.ts";

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && v === v.trim();

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): string[] {
  return Object.keys(value)
    .filter((k) => !allowed.includes(k))
    .map((k) => `${where}: campo desconhecido «${k}».`);
}

/** Base legal estruturada: diploma e artigo obrigatórios; número e alínea opcionais, nunca vazios. */
export function parseLegalReference(input: unknown): ParseResult<LegalReference> {
  if (!isRecord(input)) return { ok: false, errors: ["legal: tem de ser um objecto."] };
  const errors = onlyKeys(input, ["diploma", "article", "paragraph", "subparagraph"], "legal");
  if (!nonEmpty(input.diploma)) errors.push("legal.diploma: obrigatório.");
  if (!nonEmpty(input.article)) errors.push("legal.article: obrigatório.");
  for (const key of ["paragraph", "subparagraph"] as const) {
    if (input[key] !== undefined && !nonEmpty(input[key])) errors.push(`legal.${key}: se existir, não pode ficar vazio.`);
  }
  if (input.subparagraph !== undefined && input.paragraph === undefined) {
    errors.push("legal.subparagraph: uma alínea pede o número a que pertence.");
  }
  if (errors.length) return { ok: false, errors };
  const value: LegalReference = { diploma: input.diploma as string, article: input.article as string };
  if (input.paragraph !== undefined) value.paragraph = input.paragraph as string;
  if (input.subparagraph !== undefined) value.subparagraph = input.subparagraph as string;
  return { ok: true, value };
}

function parseStringList(input: unknown, where: string): ParseResult<string[]> {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, errors: [`${where}: lista não vazia obrigatória.`] };
  const errors: string[] = [];
  input.forEach((v, i) => {
    if (!nonEmpty(v)) errors.push(`${where}[${i}]: texto não vazio obrigatório.`);
  });
  if (new Set(input).size !== input.length) errors.push(`${where}: valores repetidos.`);
  return errors.length ? { ok: false, errors } : { ok: true, value: input as string[] };
}

function parseCondition(input: unknown, where: string): ParseResult<FiscalRuleCondition> {
  if (!isRecord(input)) return { ok: false, errors: [`${where}: tem de ser um objecto.`] };
  if (input.kind === "evidence") {
    const errors = onlyKeys(input, ["kind", "description"], where);
    if (!nonEmpty(input.description)) errors.push(`${where}.description: obrigatório.`);
    return errors.length ? { ok: false, errors } : { ok: true, value: { kind: "evidence", description: input.description as string } };
  }
  if (input.kind !== "fact") return { ok: false, errors: [`${where}.kind: tem de ser «fact» ou «evidence».`] };
  const errors = onlyKeys(input, ["kind", "fact", "operator", "values"], where);
  if (!(CONDITION_FACTS as readonly unknown[]).includes(input.fact)) {
    errors.push(`${where}.fact: facto desconhecido (${CONDITION_FACTS.join(", ")}).`);
  }
  if (input.operator !== "in" && input.operator !== "not_in") errors.push(`${where}.operator: tem de ser «in» ou «not_in».`);
  const values = parseStringList(input.values, `${where}.values`);
  if (!values.ok) errors.push(...values.errors);
  else if (input.fact === "line.exemptionCode") {
    // Os motivos de isenção têm tabela oficial (AGT, anexo 6.4): um código fora dela é recusado.
    for (const code of values.value) {
      if (!findExemptionReason(code)) errors.push(`${where}.values: motivo de isenção desconhecido na tabela AGT: ${code}.`);
    }
  }
  if (errors.length || !values.ok) return { ok: false, errors };
  return {
    ok: true,
    value: { kind: "fact", fact: input.fact as ConditionFact, operator: input.operator as "in" | "not_in", values: values.value },
  };
}

/** Lista de condições declarativas (vazia permitida). */
export function parseConditions(input: unknown): ParseResult<FiscalRuleCondition[]> {
  if (!Array.isArray(input)) return { ok: false, errors: ["conditions: tem de ser uma lista."] };
  const out: FiscalRuleCondition[] = [];
  const errors: string[] = [];
  input.forEach((c, i) => {
    const r = parseCondition(c, `conditions[${i}]`);
    if (r.ok) out.push(r.value);
    else errors.push(...r.errors);
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/** Tipos de operação: lista não vazia de textos distintos (os valores ficam para a revisão profissional). */
export function parseOperationTypes(input: unknown): ParseResult<string[]> {
  return parseStringList(input, "operationTypes");
}

const STATUSES: readonly FiscalRuleStatus[] = ["draft", "in_review", "confirmed", "active", "suspended", "expired", "superseded", "rejected"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Valida a forma completa de uma regra (campos antigos e novos). Devolve a lista de problemas; vazia = válida.
 * Não muda estados nem decide se a regra se aplica (isso é `checkApplicable`).
 */
export function fiscalRuleShapeErrors(rule: FiscalRule): string[] {
  const errors: string[] = [];
  if (!nonEmpty(rule.id)) errors.push("id: obrigatório.");
  if (!Number.isInteger(rule.version) || rule.version < 1) errors.push("version: inteiro ≥ 1.");
  if (!STATUSES.includes(rule.status)) errors.push(`status: desconhecido (${String(rule.status)}).`);
  if (!ISO_DATE.test(rule.validFrom)) errors.push("validFrom: AAAA-MM-DD.");
  if (rule.validTo !== null && (!ISO_DATE.test(rule.validTo) || rule.validTo < rule.validFrom)) {
    errors.push("validTo: AAAA-MM-DD, não anterior a validFrom.");
  }
  if (rule.origin === "legal" && !rule.legalBasis && !rule.legal) errors.push("legal: uma regra de origem legal precisa de base legal.");
  if (rule.status === "active" && rule.origin === "legal" && !rule.activationNote) {
    errors.push("activationNote: uma regra legal activa precisa de nota de activação.");
  }
  if (rule.legal !== undefined) {
    const r = parseLegalReference(rule.legal);
    if (!r.ok) errors.push(...r.errors);
  }
  if (rule.operationTypes !== undefined) {
    const r = parseOperationTypes(rule.operationTypes);
    if (!r.ok) errors.push(...r.errors);
  }
  if (rule.conditions !== undefined) {
    const r = parseConditions(rule.conditions);
    if (!r.ok) errors.push(...r.errors);
  }
  return errors;
}
