/**
 * Fiscal Engine — tipos do domínio (puros, sem I/O).
 * Ver docs/fiscal-engine/architecture.md e api-contracts.md.
 *
 * Valores monetários e percentagens circulam como strings decimais canónicas.
 */

export type Money = string;
export type Percent = string;
export type IsoDate = string; // AAAA-MM-DD

/** Ciclo de vida de uma regra (architecture.md §4). Só `active` é aplicada automaticamente. */
export type FiscalRuleStatus =
  | "draft"
  | "in_review"
  | "confirmed"
  | "active"
  | "suspended"
  | "expired"
  | "superseded"
  | "rejected";

/**
 * Tratamento fiscal de uma linha.
 * - `unconfigured`: regra INTERNA "sem imposto (regime por configurar)" — não é afirmação legal.
 * - `subject`: sujeito a imposto à taxa indicada.
 * - `exempt`: isento (exige motivo/código quando a regra o declarar).
 * - `not_subject`: não sujeito.
 */
export type FiscalTreatment = "unconfigured" | "subject" | "exempt" | "not_subject";

/** `internal`: regra técnica da plataforma, sem base legal. `legal`: regra com fundamento oficial. */
export type FiscalRuleOrigin = "internal" | "legal";

/**
 * Base legal estruturada (doc. 06 §4, conflito C5). Convive com `legalBasis` (texto livre), que se mantém
 * por compatibilidade. Os valores copiam-se da fonte oficial tal como estão escritos (ex.: article "19.º",
 * paragraph "1", subparagraph "a)"); o sistema não os interpreta.
 */
export type LegalReference = {
  /** Diploma, ex. «Lei n.º 7/19, de 24 de Abril (Código do IVA)». */
  diploma: string;
  /** Artigo, ex. «19.º». */
  article: string;
  /** Número, ex. «1». */
  paragraph?: string;
  /** Alínea, ex. «a)». */
  subparagraph?: string;
};

/**
 * Factos que uma condição pode nomear. Lista fechada para que uma condição mal escrita seja recusada na
 * validação; os VALORES aceites para cada facto não são decididos aqui (vêm da regra revista).
 */
export const CONDITION_FACTS = [
  "issuer.vatRegime",
  "customer.kind",
  "document.type",
  "line.operationType",
  "line.exemptionCode",
] as const;
export type ConditionFact = (typeof CONDITION_FACTS)[number];

/**
 * Condição declarativa de aplicação de uma regra (doc. 06 §4). É validada e guardada, mas o motor de
 * cálculo NÃO a avalia: a escolha da regra continua a ser do utilizador e só regras `active` se aplicam.
 * Várias condições numa regra leem-se como «todas» (E).
 */
export type FiscalRuleCondition =
  | { kind: "fact"; fact: ConditionFact; operator: "in" | "not_in"; values: readonly string[] }
  /** A regra depende de um comprovativo (ex.: autorização); sem prova verificada, nunca se aplica sozinha. */
  | { kind: "evidence"; description: string };

export type FiscalRule = {
  id: string; // imutável, ex. "IVA-RATE-01"
  version: number;
  origin: FiscalRuleOrigin;
  tax: "IVA" | "IS" | "IEC" | "CEOC" | "NS" | "NONE";
  treatment: FiscalTreatment;
  ratePercent: Percent;
  name: string;
  /** Rótulo curto mostrado ao utilizador. */
  label: string;
  /** Código oficial (ex. taxCode AGT NOR/ISE ou código de isenção M..) — só se confirmado. */
  officialCode: string | null;
  /** Obrigatório quando origin = "legal". Texto livre, mantido por compatibilidade com `legal`. */
  legalBasis: string | null;
  /** Base legal estruturada (opcional; ver `LegalReference`). */
  legal?: LegalReference;
  /**
   * Tipos de operação a que a regra se destina (ex.: venda de bens, prestação de serviços). Opcional; a
   * lista de valores fica por decidir na revisão profissional (doc. 06 §4) e o cálculo não a usa.
   */
  operationTypes?: readonly string[];
  /** Condições declarativas (validadas, não avaliadas pelo cálculo). */
  conditions?: readonly FiscalRuleCondition[];
  sourceUrl: string | null;
  /** Menção legal obrigatória no documento quando a regra se aplica (ex.: «IVA — Regime Simplificado»). */
  documentMention?: string;
  /** Regra exige motivo de isenção (código oficial) para ser aplicada. */
  requiresExemptionReason: boolean;
  validFrom: IsoDate;
  validTo: IsoDate | null;
  status: FiscalRuleStatus;
  /**
   * Quem activou e porquê (obrigatório para regras `active` de origem legal).
   * Ex.: decisão do responsável do projecto, com data.
   */
  activationNote?: string;
  /** Id no registo docs/fiscal-engine/tax-rules-register.md. */
  registerId: string | null;
  lastReviewed: IsoDate | null;
};

export type RuleRef = { id: string; version: number };

export type RoundingMode = "half_up" | "up";

export type RoundingPolicy = {
  id: string;
  gross: RoundingMode;
  discount: RoundingMode;
  tax: RoundingMode;
  places: number;
};

export type FiscalLineInput = {
  key: string;
  quantity: Money;
  unitPrice: Money;
  discountPercent: Percent;
  /** Regra pedida (predefinição do artigo ou escolha do utilizador); o motor valida. */
  ruleId: string;
};

export type FiscalContext = {
  /** Data fiscal relevante — determina as regras em vigor. */
  fiscalDate: IsoDate;
  /** Catálogo completo; o motor resolve o que se aplica à data. */
  catalog: readonly FiscalRule[];
  rounding: RoundingPolicy;
  /**
   * Modo de compatibilidade: aplica também regras `confirmed` não activas?
   * NÃO — reservado para testes de simulação; em produção é sempre false.
   */
  simulateConfirmedRules?: boolean;
};

export type FiscalIssueCode =
  | "FE-RULE-NOT-FOUND"
  | "FE-RULE-NOT-ACTIVE"
  | "FE-RULE-OUT-OF-VALIDITY"
  | "FE-EXEMPT-REASON-MISSING"
  | "FE-EXEMPT-REASON-UNKNOWN"
  | "FE-EXEMPT-REASON-NOT-ALLOWED"
  | "FE-LEGAL-BASIS-MISSING";

export type FiscalIssue = {
  code: FiscalIssueCode;
  severity: "error" | "warning";
  lineKey?: string;
  message: string;
  rule?: RuleRef;
};

export type CalculationStep = { label: string; formula: string; value: Money };

export type LineExplanation = {
  lineKey: string;
  rule: RuleRef | null;
  legalBasis: string | null;
  steps: CalculationStep[];
};

export type FiscalLineResult = {
  key: string;
  gross: Money;
  discount: Money;
  base: Money;
  tax: Money;
  total: Money;
  rule: RuleRef | null;
};

export type FiscalCategoryTotal = {
  rule: RuleRef;
  ruleId: string;
  label: string;
  tax: FiscalRule["tax"];
  treatment: FiscalTreatment;
  officialCode: string | null;
  ratePercent: Percent;
  base: Money;
  taxAmount: Money;
};

export type FiscalResult = {
  engineVersion: string;
  roundingPolicy: string;
  fiscalDate: IsoDate;
  lines: FiscalLineResult[];
  /** Por regra, pela ordem da primeira ocorrência; exclui `unconfigured` e regras não resolvidas. */
  byCategory: FiscalCategoryTotal[];
  totals: { subtotal: Money; discount: Money; net: Money; tax: Money; total: Money };
  issues: FiscalIssue[];
  /** true se não houver issues de severidade "error". */
  issuable: boolean;
  explanations: LineExplanation[];
  rulesUsed: RuleRef[];
};
