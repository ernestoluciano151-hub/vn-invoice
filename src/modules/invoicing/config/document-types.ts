/**
 * Tipos de documento. A disponibilidade de cada tipo depende de regras de
 * negócio e de requisitos fiscais confirmados — não são todos equivalentes.
 * Os tipos que exigem fluxos próprios (documento de origem, liquidação) ficam
 * indisponíveis até esses fluxos existirem.
 *
 * `agtCode`: código da lista oficial `documentType` (AGT-FE-v1). `null` = o tipo
 * não consta da lista oficial e não é comunicado (ex.: pró-forma, encomenda).
 * A lista de tipos foi alargada com base na análise comparativa
 * (docs/benchmark/factplus.md) — o FactPlus é fonte secundária: só a
 * existência do tipo na lista AGT é tratada como facto.
 */
export type DocumentTypeCode =
  | "invoice"
  | "invoice_receipt"
  | "proforma"
  | "credit_note"
  | "debit_note"
  | "receipt"
  | "advance_invoice"
  | "global_invoice"
  | "self_billing"
  | "transport_guide"
  | "order";

export type DocumentTypeGroup = "sales" | "adjustments" | "commercial" | "logistics";

export type DocumentTypeConfig = {
  code: DocumentTypeCode;
  label: string;
  shortLabel: string;
  group: DocumentTypeGroup;
  /** Código oficial AGT, quando existe. */
  agtCode: string | null;
  /** Pode ser preparado neste editor. */
  available: boolean;
  unavailableReason?: string;
  /** Sem valor fiscal (ex.: proforma). */
  nonFiscal?: boolean;
  /** Pró-forma/encomenda: tem data de validade em vez de vencimento. */
  hasValidity?: boolean;
};

export const DOCUMENT_TYPES: readonly DocumentTypeConfig[] = [
  { code: "invoice", label: "Factura", shortLabel: "Factura", group: "sales", agtCode: "FT", available: true },
  { code: "invoice_receipt", label: "Factura-recibo", shortLabel: "Factura-recibo", group: "sales", agtCode: "FR", available: true },
  {
    code: "proforma",
    label: "Factura pró-forma",
    shortLabel: "Pró-forma",
    group: "commercial",
    agtCode: null,
    available: true,
    nonFiscal: true,
    hasValidity: true,
  },
  {
    code: "credit_note",
    label: "Nota de crédito",
    shortLabel: "Nota de crédito",
    group: "adjustments",
    agtCode: "NC",
    available: false,
    unavailableReason: "Requer um documento de origem emitido (Fase 5).",
  },
  {
    code: "debit_note",
    label: "Nota de débito",
    shortLabel: "Nota de débito",
    group: "adjustments",
    agtCode: "ND",
    available: false,
    unavailableReason: "Requer um documento de origem emitido (Fase 5).",
  },
  {
    code: "receipt",
    label: "Recibo",
    shortLabel: "Recibo",
    group: "adjustments",
    agtCode: null, // RC/RG — escolha pendente (AGT-DOC-05)
    available: false,
    unavailableReason: "Os recibos são emitidos a partir de pagamentos registados (Fase 5).",
  },
  {
    code: "advance_invoice",
    label: "Factura de adiantamento",
    shortLabel: "Adiantamento",
    group: "sales",
    agtCode: "FA",
    available: false,
    unavailableReason: "Regras de regularização do adiantamento por confirmar.",
  },
  {
    code: "global_invoice",
    label: "Factura global",
    shortLabel: "Factura global",
    group: "sales",
    agtCode: "FG",
    available: false,
    unavailableReason: "Exige data de operação por linha e regras de agregação por confirmar.",
  },
  {
    code: "self_billing",
    label: "Autofacturação",
    shortLabel: "Autofacturação",
    group: "sales",
    agtCode: "AF",
    available: false,
    unavailableReason: "Exige acordo de autofacturação com o fornecedor; regras por confirmar.",
  },
  {
    code: "transport_guide",
    label: "Guia de transporte",
    shortLabel: "Guia de transporte",
    group: "logistics",
    agtCode: null,
    available: false,
    unavailableReason: "Não consta da lista da API de facturação electrónica; obrigações por confirmar.",
  },
  {
    code: "order",
    label: "Encomenda",
    shortLabel: "Encomenda",
    group: "commercial",
    agtCode: null,
    available: false,
    nonFiscal: true,
    hasValidity: true,
    unavailableReason: "Módulo de encomendas previsto para a Fase 5.",
  },
];

export function getDocumentType(code: DocumentTypeCode): DocumentTypeConfig {
  const t = DOCUMENT_TYPES.find((d) => d.code === code);
  if (!t) throw new Error(`Tipo de documento desconhecido: ${code}`);
  return t;
}
