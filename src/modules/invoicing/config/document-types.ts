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
  /**
   * Só nasce a partir de outro documento (nota de crédito e de débito a partir
   * da factura; recibo a partir do pagamento). Não se escolhe no editor.
   */
  fromOrigin?: string;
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
    available: true,
    fromOrigin: "Cria-se a partir da factura emitida, na página do documento.",
  },
  {
    code: "debit_note",
    label: "Nota de débito",
    shortLabel: "Nota de débito",
    group: "adjustments",
    agtCode: "ND",
    available: true,
    fromOrigin: "Cria-se a partir da factura emitida, na página do documento.",
  },
  {
    code: "receipt",
    label: "Recibo",
    shortLabel: "Recibo",
    group: "adjustments",
    agtCode: null, // RC/RG: escolha pendente (AGT-DOC-05)
    available: true,
    fromOrigin: "Nasce do registo de um pagamento, na página da factura ou em Pagamentos.",
  },
  {
    code: "advance_invoice",
    label: "Factura de adiantamento",
    shortLabel: "Adiantamento",
    group: "sales",
    agtCode: "FA",
    available: true,
  },
  {
    code: "global_invoice",
    label: "Factura global",
    shortLabel: "Factura global",
    group: "sales",
    agtCode: "FG",
    available: true,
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

/** Tipos que se escolhem livremente no editor. */
export function isSelectableInEditor(t: DocumentTypeConfig): boolean {
  return t.available && !t.fromOrigin;
}

export function getDocumentType(code: DocumentTypeCode): DocumentTypeConfig {
  const t = DOCUMENT_TYPES.find((d) => d.code === code);
  if (!t) throw new Error(`Tipo de documento desconhecido: ${code}`);
  return t;
}
