/**
 * Cadastro de itens — lógica do formulário. Os cálculos e a validação fiscal
 * vêm do Fiscal Engine; aqui só se valida o que não é fiscal (código, descrição,
 * formato do preço) e se monta o pedido ao motor.
 */
import { CATALOG_V1, RULE_UNCONFIGURED, RULE_VAT_EXEMPT, RULE_VAT_STANDARD } from "../../fiscal-engine/catalog/catalog-v1.ts";
import { AGT_EXEMPTION_REASONS } from "../../fiscal-engine/catalog/agt-exemption-reasons.ts";
import { applicableRules } from "../../fiscal-engine/domain/catalog.ts";
import { calculateItemPvp } from "../../fiscal-engine/domain/calculate.ts";
import { ROUNDING_V1 } from "../../fiscal-engine/domain/rounding.ts";
import { validateItemFiscalConfig } from "../../fiscal-engine/domain/validate.ts";
import type { FiscalRule, IsoDate } from "../../fiscal-engine/domain/types.ts";
import { parseDecimalInput } from "../../invoicing/domain/money.ts";
import { isOperationType, suggestedOperationType, type OperationType } from "../../agt/mapping/operation-types.ts";
import type { CatalogItem, ItemRetention, ItemUnitKind } from "../types.ts";

export type ItemFormValues = {
  code: string;
  description: string;
  unitKind: ItemUnitKind;
  retention: ItemRetention;
  unitPrice: string; // como escrito
  taxRuleId: string;
  exemptionCode: string; // "" = nenhum
  /** Tipo de operação da AGT; sugerido pela unidade (TB para unidade, SG para serviço). */
  operationType: OperationType;
};

export type ItemFormErrors = Partial<Record<"code" | "description" | "unitPrice" | "taxRuleId" | "exemptionCode" | "operationType", string>>;

export const EMPTY_ITEM_FORM: ItemFormValues = {
  code: "",
  description: "",
  unitKind: "service",
  retention: "none",
  unitPrice: "",
  taxRuleId: RULE_VAT_EXEMPT,
  exemptionCode: "",
  operationType: "SG",
};

const itemTypeOf = (kind: ItemUnitKind): CatalogItem["type"] => (kind === "service" ? "service" : "product");

/** Sugestão do tipo de operação para a unidade escolhida. */
export function operationTypeFor(kind: ItemUnitKind): OperationType {
  return suggestedOperationType(itemTypeOf(kind));
}

/**
 * Mudar a unidade troca o tipo de operação só se ainda estiver na sugestão da unidade anterior: uma escolha
 * do utilizador não se perde.
 */
export function withUnitKind(values: ItemFormValues, unitKind: ItemUnitKind): ItemFormValues {
  const followsSuggestion = values.operationType === operationTypeFor(values.unitKind);
  return { ...values, unitKind, operationType: followsSuggestion ? operationTypeFor(unitKind) : values.operationType };
}

const KNOWN_CODES: ReadonlySet<string> = new Set(AGT_EXEMPTION_REASONS.map((r) => r.code));

/** Opções de taxa de IVA disponíveis no cadastro: regras activas, excepto a interna. */
export function itemTaxOptions(date: IsoDate, catalog: readonly FiscalRule[] = CATALOG_V1): FiscalRule[] {
  const order = [RULE_VAT_EXEMPT, RULE_VAT_STANDARD];
  return applicableRules(catalog, date)
    .filter((r) => r.id !== RULE_UNCONFIGURED)
    .sort((a, b) => (order.indexOf(a.id) + 99) % 99 - (order.indexOf(b.id) + 99) % 99);
}

export function isExemptRule(ruleId: string, catalog: readonly FiscalRule[] = CATALOG_V1): boolean {
  return catalog.some((r) => r.id === ruleId && r.requiresExemptionReason);
}

/** PVP calculado pelo motor; null se o preço ainda não for válido. */
export function itemPvp(values: Pick<ItemFormValues, "unitPrice" | "taxRuleId">, date: IsoDate): string | null {
  const price = parseDecimalInput(values.unitPrice);
  if (price === null || price.startsWith("-")) return null;
  const r = calculateItemPvp({ fiscalDate: date, catalog: CATALOG_V1, rounding: ROUNDING_V1 }, { unitPrice: price, ruleId: values.taxRuleId });
  return r.issues.length ? null : r.pvp;
}

export function validateItemForm(
  values: ItemFormValues,
  date: IsoDate,
  existingCodes: ReadonlySet<string>,
): ItemFormErrors {
  const e: ItemFormErrors = {};
  const code = values.code.trim();
  if (!code) e.code = "Indique o código.";
  else if (code.length > 60) e.code = "Máximo de 60 caracteres.";
  else if (existingCodes.has(code.toLowerCase())) e.code = "Já existe um item com este código.";
  const desc = values.description.trim();
  if (!desc) e.description = "Indique a descrição.";
  else if (desc.length > 200) e.description = "Máximo de 200 caracteres.";
  const price = parseDecimalInput(values.unitPrice);
  if (price === null) e.unitPrice = "Preço inválido.";
  else if (price.startsWith("-")) e.unitPrice = "O preço não pode ser negativo.";
  if (!isOperationType(values.operationType)) e.operationType = "Escolha o tipo de operação.";

  // Fiscal: delegado no motor.
  for (const issue of validateItemFiscalConfig(
    CATALOG_V1,
    { ruleId: values.taxRuleId || null, exemptionCode: values.exemptionCode || null },
    date,
    KNOWN_CODES,
  )) {
    if (issue.code.startsWith("FE-EXEMPT")) e.exemptionCode = issue.message;
    else e.taxRuleId = issue.message;
  }
  return e;
}

export function itemFromForm(values: ItemFormValues, id: string, now: string, previous?: CatalogItem): CatalogItem {
  const price = parseDecimalInput(values.unitPrice) ?? "0";
  return {
    id,
    code: values.code.trim(),
    name: values.description.trim(),
    type: itemTypeOf(values.unitKind),
    unit: values.unitKind === "service" ? "serviço" : "un",
    unitPrice: price,
    taxRuleId: values.taxRuleId,
    exemptionCode: isExemptRule(values.taxRuleId) ? values.exemptionCode : null,
    operationType: values.operationType,
    retention: values.retention,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    source: "local",
  };
}

export function formFromItem(item: CatalogItem): ItemFormValues {
  return {
    code: item.code,
    description: item.name,
    unitKind: item.type === "service" ? "service" : "unit",
    retention: item.retention ?? "none",
    unitPrice: item.unitPrice.replace(".", ","),
    taxRuleId: item.taxRuleId ?? RULE_VAT_EXEMPT,
    exemptionCode: item.exemptionCode ?? "",
    operationType: item.operationType ?? suggestedOperationType(item.type),
  };
}
