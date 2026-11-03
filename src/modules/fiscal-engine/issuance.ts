/**
 * Totais na emissão, calculados no servidor pelo Fiscal Engine com o catálogo real (CATALOG_V1), na data
 * do documento e sem simulação: só regras `active` e em vigor. O browser mostra os totais; quem os
 * congela é o servidor (docs/fiscal-engine/architecture.md, «Emissão backend + snapshot»).
 */
import type { DocumentTotals, LineInput } from "../invoicing/domain/calculate.ts";
import { NO_TAX } from "../invoicing/config/tax-rates.ts";
import { CATALOG_V1, RULE_UNCONFIGURED } from "./catalog/catalog-v1.ts";
import { calculateFiscalDocument } from "./domain/calculate.ts";
import { ROUNDING_V1 } from "./domain/rounding.ts";
import type { FiscalIssue, FiscalRule } from "./domain/types.ts";
import { documentTotalsFromResult } from "./legacy-adapter.ts";

export type IssuanceTotals = { totals: DocumentTotals; issues: FiscalIssue[]; issuable: boolean };

/** Os documentos guardam o id da regra em `taxRateId` («none» nos rascunhos antigos sem imposto). */
const ruleIdOf = (taxRateId: string) => (taxRateId === NO_TAX.id ? RULE_UNCONFIGURED : taxRateId);

export function issuanceTotals(lines: readonly LineInput[], fiscalDate: string, catalog: readonly FiscalRule[] = CATALOG_V1): IssuanceTotals {
  const result = calculateFiscalDocument(
    { fiscalDate, catalog, rounding: ROUNDING_V1 },
    lines.map((l, i) => ({ key: `l${i}`, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent, ruleId: ruleIdOf(l.taxRateId) })),
  );
  return { totals: documentTotalsFromResult(result, (ruleId) => ruleId), issues: result.issues, issuable: result.issuable };
}
