/**
 * Documento guardado → objecto que o registarFactura recebe (F4 parte 1, docs/agt/plano-homologacao.md). Puro, sem I/O.
 *
 * Não calcula impostos: os valores são os congelados na emissão pelo Fiscal Engine (`totals`) e os campos do
 * imposto (taxType, taxCode, taxPercentage) vêm da regra do catálogo. O que faz é verificar que esses valores
 * coincidem com as fórmulas da AGT e recusar o documento quando não coincidem, em vez de os acertar (P-AGT-17).
 *
 * Fórmulas [DOC] (AGT-FE v2, «Registar Factura», lido a 07/12/2026):
 * - creditAmount = quantity × unitPrice truncado à 2.ª casa; unitPrice é o preço já com o desconto da linha.
 * - debitAmount (NC): o texto diz «arredondado por excesso» na descrição do campo e «truncado» na secção do cálculo
 *   (I-29). Enquanto a AGT não esclarecer, só sai a NC em que as duas leituras dão o mesmo valor.
 * - IVA da linha = taxPercentage × valorBase arredondado por excesso ao cêntimo, com valorBase = quantity × unitPrice
 *   truncado à 10.ª casa.
 *
 * Pontos [HIP], a confirmar na homologação:
 * - companyName é o nome do cliente, como no exemplo oficial (P-AGT-06, decidido pelo responsável a 07/12/2026).
 * - systemEntryDate é a hora da emissão em UTC, como no exemplo oficial («2025-11-04T11:15:30Z»).
 * - taxCountryRegion é sempre AO; uma empresa em Cabinda (AO-CAB) fica recusada até se confirmar a regra.
 *
 * Fora desta versão (recusados com motivo): recibos, pró-formas, autofacturação, guias, encomendas, factura final
 * com adiantamentos, outra moeda que não o kwanza e linhas sem código, unidade ou tipo de operação.
 */
import { D } from "../../fiscal-engine/domain/rounding.ts";
import { checkApplicable } from "../../fiscal-engine/domain/catalog.ts";
import { CATALOG_V1, RULE_UNCONFIGURED } from "../../fiscal-engine/catalog/catalog-v1.ts";
import type { FiscalRule } from "../../fiscal-engine/domain/types.ts";
import { NO_TAX } from "../../invoicing/config/tax-rates.ts";
import { toLineInput } from "../../invoicing/domain/validate.ts";
import { isAngola } from "../../customers/domain/customer-form.ts";
import type { StoredDocument } from "../../documents/stored.ts";
import { isAgtConvertibleType, toAgtDocumentType } from "./document-types.ts";
import { isOperationType, type OperationType } from "./operation-types.ts";
import type { IssuedDocumentForAgt, IssuedLine, IssuedLineTax } from "./register-invoice.ts";

export type AgtConversionProblemCode =
  | "not_issued"
  | "type_not_supported"
  | "agt_number_missing"
  | "issued_at_missing"
  | "totals_missing"
  | "currency_not_supported"
  | "advances_not_supported"
  | "customer_missing"
  | "customer_country"
  | "cabinda_region"
  | "credit_reference_missing"
  | "correction_reference_missing"
  | "no_lines"
  | "line_operation_type"
  | "line_code"
  | "line_unit"
  | "line_description"
  | "line_quantity"
  | "line_operation_date"
  | "line_tax_rule"
  | "line_exemption"
  | "line_amount_rounding"
  | "line_tax_rounding"
  | "totals_mismatch";

/** Motivo de recusa. A mensagem não leva dados do cliente: pode ir para os registos da tarefa. */
export type AgtConversionProblem = { code: AgtConversionProblemCode; message: string; line?: number };

export type AgtConversion = { ok: true; document: IssuedDocumentForAgt } | { ok: false; problems: AgtConversionProblem[] };

export type StoredDocumentForAgt = {
  document: StoredDocument;
  /** `document.agt_document_no`, gravado na emissão pela série da AGT. */
  agtDocumentNo: string | null;
  /** `document.issued_at` (hora da emissão gravada pelo servidor). */
  issuedAt: Date | string | null;
  /** Nota de crédito ou de débito: `agt_document_no` do documento de origem. */
  originAgtDocumentNo?: string | null;
  /**
   * Correcção (F7): `agt_document_no` do documento rejeitado que ela corrige, lido da base e só quando ele
   * está mesmo «rejected». Vai em `rejectedDocumentNo`, com `documentStatus` "C" ([DOC] E46).
   */
  rejectedAgtDocumentNo?: string | null;
};


/** [DOC] Comprimentos máximos do registarFactura. */
const MAX = { productCode: 60, productDescription: 200, unitOfMeasure: 20, reference: 60, reason: 60 } as const;

const trunc = (value: D, places: number) => value.toDecimalPlaces(places, D.ROUND_DOWN);
const ceil = (value: D, places: number) => value.toDecimalPlaces(places, D.ROUND_UP);
const money = (value: string) => new D(value).toFixed(2);
/** Decimal sem notação científica nem zeros à direita: «66.667», «100». */
const plain = (value: D) => value.toFixed();

/** «2026-11-03T10:00:00Z»: segundos, sem milésimas, em UTC. */
function systemEntryDate(issuedAt: Date | string): string | null {
  const date = issuedAt instanceof Date ? issuedAt : new Date(issuedAt);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.toISOString().slice(0, 19)}Z`;
}

/** Regra do Fiscal Engine da linha → campos do imposto. Só regras activas, em vigor e com código oficial. */
function lineTax(
  rule: FiscalRule,
  exemptionCode: string | null | undefined,
  contribution: string,
): { ok: true; tax: IssuedLineTax } | { ok: false; code: AgtConversionProblemCode; message: string } {
  const refuse = (code: AgtConversionProblemCode, message: string) => ({ ok: false, code, message }) as const;
  if (rule.treatment === "unconfigured" || rule.tax === "NONE") return refuse("line_tax_rule", "A linha não tem imposto configurado.");
  if (rule.tax !== "IVA") return refuse("line_tax_rule", `O imposto ${rule.tax} ainda não é enviado.`);
  if (!rule.officialCode) return refuse("line_tax_rule", `A regra ${rule.id} não tem o código oficial da AGT.`);
  const tax: IssuedLineTax = {
    taxType: rule.tax,
    taxCountryRegion: "AO",
    taxCode: rule.officialCode,
    taxPercentage: rule.ratePercent,
    taxContribution: contribution,
  };
  if (rule.requiresExemptionReason || rule.officialCode === "ISE") {
    const code = exemptionCode?.trim();
    if (!code) return refuse("line_exemption", "A linha isenta não tem o motivo de isenção.");
    tax.taxExemptionCode = code;
  }
  return { ok: true, tax };
}

export function convertStoredDocument(input: StoredDocumentForAgt, catalog: readonly FiscalRule[] = CATALOG_V1): AgtConversion {
  const { document: doc } = input;
  const { draft } = doc;
  const problems: AgtConversionProblem[] = [];
  const problem = (code: AgtConversionProblemCode, message: string, line?: number) => {
    problems.push(line === undefined ? { code, message } : { code, message, line });
  };

  if (doc.status !== "issued") problem("not_issued", "O documento não está emitido.");
  const documentType = toAgtDocumentType(doc.type);
  if (!documentType || !isAgtConvertibleType(doc.type) || doc.type !== draft.documentType) {
    problem("type_not_supported", "Este tipo de documento ainda não é enviado à AGT.");
    return { ok: false, problems };
  }
  const documentNo = input.agtDocumentNo?.trim();
  if (!documentNo) problem("agt_number_missing", "O documento não tem número da série da AGT.");
  const entry = input.issuedAt ?? doc.issuedAt ?? null;
  const entryDate = entry === null ? null : systemEntryDate(entry);
  if (!entryDate) problem("issued_at_missing", "Falta a hora da emissão.");
  if (draft.currency !== "AOA") problem("currency_not_supported", "Só documentos em kwanzas são enviados.");
  if ((draft.advanceIds?.length ?? 0) > 0) problem("advances_not_supported", "A factura final com adiantamentos ainda não é enviada.");
  if (doc.company && doc.company.province.trim().toLowerCase() === "cabinda") {
    problem("cabinda_region", "Empresas da região de Cabinda (AO-CAB) ainda não são enviadas.");
  }

  const customer = draft.customer;
  if (!customer || !customer.name.trim()) problem("customer_missing", "O documento não tem cliente.");
  else if (!isAngola(customer.country)) problem("customer_country", "Clientes de fora de Angola ainda não são enviados.");

  let reference: IssuedLine["reference"];
  if (documentType === "NC" || documentType === "ND") {
    const originNo = input.originAgtDocumentNo?.trim();
    if (originNo) {
      const reason = draft.origin?.reason.trim().slice(0, MAX.reason);
      reference = { reference: originNo.slice(0, MAX.reference), ...(reason ? { reason } : {}) };
    } else if (documentType === "NC") {
      problem("credit_reference_missing", "O documento de origem da nota de crédito não tem número da AGT.");
    }
  }

  const rejectedNo = draft.correction ? input.rejectedAgtDocumentNo?.trim() || null : null;
  if (draft.correction && !rejectedNo) {
    problem("correction_reference_missing", "O documento que esta correcção corrige não está rejeitado pela AGT ou não tem número da AGT.");
  }

  const totals = doc.totals;
  if (!totals) {
    problem("totals_missing", "O documento não tem totais congelados.");
    return { ok: false, problems };
  }
  if (draft.lines.length === 0) problem("no_lines", "O documento não tem linhas.");
  if (totals.lines.length !== draft.lines.length) {
    problem("totals_mismatch", "As linhas não batem com os totais congelados.");
    return { ok: false, problems };
  }

  const lines: IssuedLine[] = [];
  let netSum = new D(0);
  let taxSum = new D(0);
  draft.lines.forEach((line, i) => {
    const n = i + 1;
    const frozen = totals.lines[i];
    netSum = netSum.plus(frozen.base);
    taxSum = taxSum.plus(frozen.tax);

    if (!isOperationType(line.operationType)) problem("line_operation_type", "A linha não tem tipo de operação.", n);
    const code = line.code.trim();
    if (!code || code.length > MAX.productCode) problem("line_code", "A linha não tem código de artigo (até 60 caracteres).", n);
    const unit = line.unit.trim();
    if (!unit || unit.length > MAX.unitOfMeasure) problem("line_unit", "A linha não tem unidade (até 20 caracteres).", n);
    const description = line.description.trim();
    if (!description || description.length > MAX.productDescription) problem("line_description", "A descrição da linha está vazia ou passa de 200 caracteres.", n);
    if ((documentType === "FG" || documentType === "GF") && !line.operationDate) {
      problem("line_operation_date", "Falta a data da operação da linha.", n);
    }

    const values = toLineInput(line);
    const quantity = new D(values.quantity);
    const priceBase = new D(values.unitPrice);
    if (!quantity.gt(0) || priceBase.isNegative()) {
      problem("line_quantity", "A quantidade ou o preço da linha não são válidos.", n);
      return;
    }
    const unitPrice = priceBase.times(new D(1).minus(new D(values.discountPercent).div(100)));
    const exact = quantity.times(unitPrice);

    // P-AGT-17 / I-29: só sai o montante que a AGT calcula da mesma maneira.
    const truncated = trunc(exact, 2);
    if (!truncated.eq(frozen.base) || (documentType === "NC" && !ceil(exact, 2).eq(truncated))) {
      problem("line_amount_rounding", "O montante da linha não coincide com o cálculo da AGT (arredondamento por confirmar, P-AGT-17).", n);
    }

    const ruleId = values.taxRateId === NO_TAX.id ? RULE_UNCONFIGURED : values.taxRateId;
    const applicable = checkApplicable(catalog, ruleId, draft.issueDate);
    if (!applicable.ok) {
      problem("line_tax_rule", "A regra fiscal da linha não está activa na data do documento.", n);
      return;
    }
    const tax = lineTax(applicable.rule, line.exemptionCode, money(frozen.tax));
    if (!tax.ok) {
      problem(tax.code, tax.message, n);
      return;
    }
    const agtTax = ceil(trunc(exact, 10).times(applicable.rule.ratePercent).div(100), 2);
    if (!agtTax.eq(frozen.tax)) {
      problem("line_tax_rounding", "O imposto da linha não coincide com o cálculo da AGT.", n);
    }

    lines.push({
      lineNumber: n,
      // Sem tipo de operação, o problema já está registado e o documento não sai.
      operationType: line.operationType as OperationType,
      ...(line.operationDate && (documentType === "FG" || documentType === "GF") ? { operationDate: line.operationDate } : {}),
      productCode: code,
      productDescription: description,
      quantity: plain(quantity),
      unitOfMeasure: unit,
      unitPriceBase: plain(priceBase),
      unitPrice: plain(unitPrice),
      netAmount: money(frozen.base),
      settlementAmount: money(frozen.discount),
      taxes: [tax.tax],
      ...(reference ? { reference } : {}),
    });
  });

  if (!netSum.eq(totals.netTotal) || !taxSum.eq(totals.taxTotal) || !netSum.plus(taxSum).eq(totals.total)) {
    problem("totals_mismatch", "Os totais do documento não batem com a soma das linhas.");
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    document: {
      documentNo: documentNo!,
      ...(rejectedNo ? { documentStatus: "C" as const, rejectedDocumentNo: rejectedNo } : { documentStatus: "N" as const }),
      documentDate: draft.issueDate,
      documentType,
      systemEntryDate: entryDate!,
      customerTaxID: customer!.taxId.trim() || null,
      customerCountry: "AO",
      companyName: customer!.name.trim(),
      lines,
      totals: { taxPayable: money(totals.taxTotal), netTotal: money(totals.netTotal), grossTotal: money(totals.total) },
    },
  };
}
