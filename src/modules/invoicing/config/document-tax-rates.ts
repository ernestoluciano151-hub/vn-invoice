/**
 * Taxas que o editor de documentos usa: as regras activas do Fiscal Engine na
 * data do documento. Nenhuma taxa é escrita aqui.
 */
import { CATALOG_V1 } from "../../fiscal-engine/catalog/catalog-v1.ts";
import { applicableRules } from "../../fiscal-engine/domain/catalog.ts";
import { legacyTaxRateFromRule } from "../../fiscal-engine/legacy-adapter.ts";
import { NO_TAX, type TaxRate } from "./tax-rates.ts";
import { isValidIsoDate } from "./commercial-terms.ts";

/** Todas as regras aplicáveis, incluindo "sem imposto" (só para ler rascunhos antigos). */
export function documentTaxRates(date: string, fallbackDate: string): TaxRate[] {
  return applicableRules(CATALOG_V1, isValidIsoDate(date) ? date : fallbackDate).map(legacyTaxRateFromRule);
}

/** Opções mostradas ao utilizador: IVA e isenção. "Sem imposto" não é uma escolha válida. */
export function selectableTaxRates(rates: readonly TaxRate[]): TaxRate[] {
  const order = (r: TaxRate) => (r.kind === "exempt" ? 0 : 1);
  return rates.filter((r) => r.id !== NO_TAX.id).sort((a, b) => order(a) - order(b));
}
