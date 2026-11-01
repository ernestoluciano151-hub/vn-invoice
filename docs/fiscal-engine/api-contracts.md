# Fiscal Engine — Contratos internos

> Proposta. Nomes internos (não são endpoints públicos). Tipos em TypeScript; valores monetários sempre como string decimal.

```ts
type Money = string;        // "1234.56"
type Percent = string;      // "14"
type IsoDate = string;      // "2026-10-29"

type RuleRef = { id: string; version: number };

type FiscalContext = {
  tenantId: string;
  fiscalDate: IsoDate;                 // data fiscal relevante (regra legal por confirmar — P-FE-01)
  company: { profileVersion: number; vatRegime: string | null; activities: string[]; benefits: RuleRef[] };
  customer: { country: string; taxId: string | null; flags: string[] };
  documentType: DocumentTypeCode;
  currency: "AOA";
  rules: ResolvedRule[];               // já filtradas: active + vigentes na fiscalDate
  rounding: RoundingPolicyRef;
};

type FiscalLineInput = {
  key: string;
  quantity: Money; unitPrice: Money; discountPercent: Percent;
  priceIncludesVat?: boolean;          // só se regra confirmada o permitir
  treatment: { ruleId: string } | null; // pedido (predefinição do artigo ou escolha); o motor valida
  withholdingRuleId?: string | null;
};

type FiscalIssue = { code: string; severity: "error" | "warning"; lineKey?: string; message: string; ruleRef?: RuleRef };

type LineExplanation = {
  lineKey: string; rule: RuleRef; legalBasis: string;
  steps: { label: string; formula: string; value: Money }[];   // ex. "base = bruto − desconto"
  rounding: { step: string; mode: "half_up" | "up"; from: string; to: Money }[];
};

type FiscalResult = {
  lines: { key: string; gross: Money; discount: Money; base: Money; tax: Money; withholding: Money; total: Money; rule: RuleRef | null }[];
  byCategory: { rule: RuleRef; tax: string; officialCode: string | null; ratePercent: Percent | null; base: Money; tax: Money }[];
  withholdings: { rule: RuleRef; base: Money; amount: Money }[];
  totals: { subtotal: Money; discount: Money; net: Money; tax: Money; withholding: Money; total: Money; payable: Money };
  issues: FiscalIssue[];
  explanations: LineExplanation[];
  rulesUsed: RuleRef[];
  engineVersion: string;
};
```

## Operações

| Operação | Entrada | Saída | Erros típicos | Permissão |
|---|---|---|---|---|
| `resolveRules(catalog, date, tenant)` | lista de regras, data | regras aplicáveis | — | interno |
| `determineTreatment(ctx, item, requested)` | contexto, artigo | `RuleRef` ou issue | `FE-TREATMENT-UNKNOWN`, `FE-RULE-INACTIVE`, `FE-BENEFIT-UNVERIFIED` | interno |
| `validateItemConfig(item, catalog, date)` | config do artigo | issues | `FE-EXEMPT-REASON-MISSING`, `FE-CODE-UNCONFIRMED` | `items.write` |
| `calculateLine(ctx, line)` | — | linha + explicação | — | interno |
| `calculateDocument(ctx, lines)` | — | `FiscalResult` | ver validação | `documents.preview` |
| `validateBeforeIssue(ctx, lines, clientResult?)` | — | `FiscalResult` + divergências | `FE-REGIME-MISSING`, `FE-RESULT-MISMATCH` | `documents.issue` |
| `explain(snapshot)` | snapshot | explicações | — | `documents.read` |
| `getRule(id, version)` | — | regra | — | `fiscal.read` |
| `proposeRule / reviewRule / activateRule / suspendRule` | regra + justificação + fonte | nova versão + auditoria | `FE-UNAUTHORIZED`, `FE-SOURCE-MISSING` | `fiscal.rules.manage` (equipa da plataforma, nunca utilizador de tenant) |

**Determinismo:** `calculateDocument` não lê relógio, BD nem ambiente; tudo vem no contexto. Mesma entrada + mesmas versões ⇒ mesmo resultado (teste de propriedade).

**Sem escolha silenciosa:** linha sem tratamento resolvível ⇒ `error`; o total do documento é devolvido mas `issuable=false`.
