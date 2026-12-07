/**
 * Catálogo inicial do Fiscal Engine (em memória até à Fase 3).
 *
 * - FE-INTERNAL-UNCONFIGURED: regra INTERNA equivalente a `NO_TAX` actual
 *   ("Sem imposto — regime fiscal por configurar"). Não é afirmação legal.
 *   Única regra `active`.
 * - IVA-RATE-01 (14%) e IVA-ISENTO (0% + motivo AGT obrigatório): ACTIVAS por
 *   decisão do responsável do projecto (01/11/2026) — são as opções que o
 *   utilizador escolhe no cadastro do item. O enquadramento é declarado pelo
 *   utilizador; o sistema não o decide (docs/compliance P-TEN-02).
 * - IVA-RATE-02..04 e regime simplificado: confirmadas em fonte oficial mas
 *   `confirmed` — NÃO activas — até decisão/revisão (architecture.md §4).
 */
import type { FiscalRule } from "../domain/types.ts";

const CIVA = "Código do IVA (Lei n.º 7/19, de 24 de Abril), alterado e republicado pela Lei n.º 14/23, de 28 de Dezembro";
const CIVA_URL = "https://www.ucm.minfin.gov.ao/cs/groups/public/documents/document/aw4z/nzu5/~edisp/minfin3759673.pdf";

export const RULE_UNCONFIGURED = "FE-INTERNAL-UNCONFIGURED";
export const RULE_SIMPLIFIED_REGIME = "IVA-REG-SIMP-NOLIQ";
export const RULE_VAT_STANDARD = "IVA-RATE-01";
export const RULE_VAT_EXEMPT = "IVA-ISENTO";
const OWNER_DECISION =
  "Activada por decisão do responsável do projecto (01/11/2026): opção escolhida pelo utilizador no cadastro do item.";

export const CATALOG_V1: readonly FiscalRule[] = [
  {
    id: RULE_UNCONFIGURED,
    version: 1,
    origin: "internal",
    tax: "NONE",
    treatment: "unconfigured",
    ratePercent: "0",
    name: "Sem imposto (regime fiscal por configurar)",
    label: "Sem imposto (regime fiscal por configurar)",
    officialCode: null,
    legalBasis: null,
    sourceUrl: null,
    requiresExemptionReason: false,
    validFrom: "2000-01-01",
    validTo: null,
    status: "active",
    registerId: null,
    lastReviewed: "2026-10-29",
  },
  {
    id: "IVA-RATE-01",
    version: 1,
    origin: "legal",
    tax: "IVA",
    treatment: "subject",
    ratePercent: "14",
    name: "IVA — taxa geral",
    label: "IVA 14%",
    // taxCode AGT «NOR - Taxa normal»: a tabela de cenários do registarFactura v2 dá IVA NOR com taxPercentage 14
    // e taxCountryRegion AO (cenário 1). Lida a 07/12/2026 em
    // portaldoparceiro.minfin.gov.ao/doc-agt/doc-agt/2/servicos/servicos_solicitar_registo.html. Não entra no cálculo.
    officialCode: "NOR",
    legalBasis: `${CIVA}, art. 19.º, n.º 1, alínea a)`,
    sourceUrl: CIVA_URL,
    requiresExemptionReason: false,
    validFrom: "2023-12-28",
    validTo: null,
    status: "active",
    registerId: "IVA-RATE-01",
    lastReviewed: "2026-11-01",
    activationNote: OWNER_DECISION,
  },
  {
    id: "IVA-RATE-02",
    version: 1,
    origin: "legal",
    tax: "IVA",
    treatment: "subject",
    ratePercent: "7",
    name: "IVA — regime simplificado (sobre o volume de negócios recebido)",
    label: "IVA 7% (regime simplificado)",
    officialCode: null,
    legalBasis: `${CIVA}, art. 19.º, n.º 1, alínea b)`,
    sourceUrl: CIVA_URL,
    requiresExemptionReason: false,
    validFrom: "2023-12-28",
    validTo: null,
    status: "confirmed",
    registerId: "IVA-RATE-02",
    lastReviewed: "2026-10-29",
  },
  {
    id: "IVA-RATE-03",
    version: 1,
    origin: "legal",
    tax: "IVA",
    treatment: "subject",
    ratePercent: "7",
    name: "IVA — hotelaria e restauração (condições cumulativas do art. 19.º, n.º 2)",
    label: "IVA 7% (hotelaria e restauração)",
    officialCode: null,
    legalBasis: `${CIVA}, art. 19.º, n.º 1, alínea c), e n.º 2`,
    sourceUrl: CIVA_URL,
    requiresExemptionReason: false,
    validFrom: "2023-12-28",
    validTo: null,
    status: "confirmed",
    registerId: "IVA-RATE-03",
    lastReviewed: "2026-10-29",
  },
  {
    id: "IVA-RATE-04",
    version: 1,
    origin: "legal",
    tax: "IVA",
    treatment: "subject",
    ratePercent: "5",
    name: "IVA — taxa reduzida (bens alimentares do Anexo I e insumos agrícolas do Anexo II)",
    label: "IVA 5% (Anexos I e II)",
    officialCode: null,
    legalBasis: `${CIVA}, art. 19.º, n.º 1, alínea d); Anexos I e II`,
    sourceUrl: CIVA_URL,
    requiresExemptionReason: false,
    validFrom: "2023-12-28",
    validTo: null,
    status: "confirmed",
    registerId: "IVA-RATE-04",
    lastReviewed: "2026-10-29",
  },
  {
    // Sujeito passivo do regime simplificado: não liquida IVA na factura (só o regime
    // geral liquida — CIVA art. 34.º n.º 4) e a factura leva a menção do art. 69.º-B.
    // O IVA (7% sobre recebimentos, art. 69.º-C) é apurado na declaração da empresa,
    // não por linha. Código AGT M00 — tabela de isenções (anexo 6.4), sem norma indicada;
    // por isso `officialCode` fica nulo até confirmação (review-questions.md C2/D1).
    id: RULE_SIMPLIFIED_REGIME,
    version: 1,
    origin: "legal",
    tax: "IVA",
    treatment: "not_subject",
    ratePercent: "0",
    name: "IVA não liquidado na factura — regime simplificado",
    label: "IVA — Regime Simplificado",
    officialCode: null,
    legalBasis: `${CIVA}, art. 34.º, n.º 4 (só o regime geral liquida IVA na factura) e art. 69.º-B (menção obrigatória)`,
    sourceUrl: CIVA_URL,
    documentMention: "IVA — Regime Simplificado",
    requiresExemptionReason: false,
    validFrom: "2023-12-28",
    validTo: null,
    status: "confirmed",
    registerId: "IVA-REG-GER-03; IVA-REG-SIMP-02",
    lastReviewed: "2026-11-01",
  },
  {
    // Isenção/não liquidação: 0% com motivo OBRIGATÓRIO da tabela oficial AGT
    // (catalog/agt-exemption-reasons.ts). O motivo é escolhido pelo utilizador.
    id: RULE_VAT_EXEMPT,
    version: 1,
    origin: "legal",
    tax: "IVA",
    treatment: "exempt",
    ratePercent: "0",
    name: "IVA — isento / não liquidado (motivo AGT obrigatório)",
    label: "Isento (0%)",
    officialCode: "ISE",
    legalBasis: "Motivo escolhido pelo utilizador na tabela oficial AGT de isenções de IVA (anexo 6.4); a norma legal consta da menção de cada código",
    sourceUrl: "https://quiosqueagt.minfin.gov.ao/doc-agt/doc-agt/2/anexos.html",
    requiresExemptionReason: true,
    validFrom: "2023-12-28",
    validTo: null,
    status: "active",
    registerId: "AGT-ISE-*",
    lastReviewed: "2026-11-01",
    activationNote: OWNER_DECISION,
  },
];
