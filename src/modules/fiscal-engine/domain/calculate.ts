/**
 * Fiscal Engine — cálculo de linhas e documentos.
 *
 * Determinístico: não lê relógio, ambiente nem base de dados; tudo vem no contexto.
 * Reproduz exactamente o cálculo actual (docs/fiscal-engine/current-behavior.md),
 * com uma diferença deliberada e documentada: uma regra que não pode ser aplicada
 * (inexistente, inactiva ou fora de vigência) dá imposto 0 **e** um erro explícito,
 * em vez de ser ignorada em silêncio.
 */
import { checkApplicable } from "./catalog.ts";
import { D, roundWith } from "./rounding.ts";
import type {
  FiscalCategoryTotal,
  FiscalContext,
  FiscalIssue,
  FiscalLineInput,
  FiscalLineResult,
  FiscalResult,
  FiscalRule,
  LineExplanation,
  RuleRef,
} from "./types.ts";

export const ENGINE_VERSION = "fiscal-engine-0.1.0";

const ref = (r: FiscalRule): RuleRef => ({ id: r.id, version: r.version });
const fix = (v: D, places: number) => v.toFixed(places);

export function calculateFiscalLine(
  ctx: FiscalContext,
  line: FiscalLineInput,
): { result: FiscalLineResult; explanation: LineExplanation; issues: FiscalIssue[]; rule: FiscalRule | null } {
  const p = ctx.rounding.places;
  const issues: FiscalIssue[] = [];
  const check = checkApplicable(ctx.catalog, line.ruleId, ctx.fiscalDate, ctx.simulateConfirmedRules === true);
  const rule = check.ok ? check.rule : null;
  if (!check.ok) issues.push({ ...check.issue, lineKey: line.key });

  const gross = roundWith(new D(line.quantity).times(line.unitPrice), ctx.rounding.gross, p);
  const discount = roundWith(gross.times(line.discountPercent).dividedBy(100), ctx.rounding.discount, p);
  const base = gross.minus(discount);
  const tax = rule ? roundWith(base.times(rule.ratePercent).dividedBy(100), ctx.rounding.tax, p) : new D(0);
  const total = base.plus(tax);

  const steps = [
    { label: "Bruto", formula: `round_${ctx.rounding.gross}(${line.quantity} × ${line.unitPrice})`, value: fix(gross, p) },
    { label: "Desconto", formula: `round_${ctx.rounding.discount}(bruto × ${line.discountPercent}%)`, value: fix(discount, p) },
    { label: "Base tributável", formula: "bruto − desconto", value: fix(base, p) },
    {
      label: "Imposto",
      formula: rule ? `round_${ctx.rounding.tax}(base × ${rule.ratePercent}%)` : "regra não aplicável → 0",
      value: fix(tax, p),
    },
    { label: "Total da linha", formula: "base + imposto", value: fix(total, p) },
  ];

  return {
    result: {
      key: line.key,
      gross: fix(gross, p),
      discount: fix(discount, p),
      base: fix(base, p),
      tax: fix(tax, p),
      total: fix(total, p),
      rule: rule ? ref(rule) : null,
    },
    explanation: { lineKey: line.key, rule: rule ? ref(rule) : null, legalBasis: rule?.legalBasis ?? null, steps },
    issues,
    rule,
  };
}

/**
 * PVP de um artigo: preço unitário + imposto de UMA unidade, com as mesmas regras
 * e arredondamentos do documento (o PVP é indicativo; a factura recalcula).
 */
export function calculateItemPvp(
  ctx: FiscalContext,
  item: { unitPrice: string; ruleId: string },
): { pvp: string; tax: string; issues: FiscalIssue[] } {
  const r = calculateFiscalLine(ctx, { key: "item", quantity: "1", unitPrice: item.unitPrice, discountPercent: "0", ruleId: item.ruleId });
  return { pvp: r.result.total, tax: r.result.tax, issues: r.issues };
}

export function calculateFiscalDocument(ctx: FiscalContext, lines: readonly FiscalLineInput[]): FiscalResult {
  const p = ctx.rounding.places;
  const computed = lines.map((l) => calculateFiscalLine(ctx, l));

  let subtotal = new D(0);
  let discount = new D(0);
  let net = new D(0);
  let tax = new D(0);
  const categories = new Map<string, { rule: FiscalRule; base: D; tax: D }>();
  const rulesUsed = new Map<string, RuleRef>();

  for (const c of computed) {
    subtotal = subtotal.plus(c.result.gross);
    discount = discount.plus(c.result.discount);
    net = net.plus(c.result.base);
    tax = tax.plus(c.result.tax);
    if (!c.rule) continue;
    const key = `${c.rule.id}@${c.rule.version}`;
    rulesUsed.set(key, ref(c.rule));
    if (c.rule.treatment === "unconfigured") continue; // equivalente a kind "none" (excluído do quadro)
    const acc = categories.get(key) ?? { rule: c.rule, base: new D(0), tax: new D(0) };
    categories.set(key, { rule: c.rule, base: acc.base.plus(c.result.base), tax: acc.tax.plus(c.result.tax) });
  }

  const byCategory: FiscalCategoryTotal[] = [...categories.values()].map(({ rule, base, tax: t }) => ({
    rule: ref(rule),
    ruleId: rule.id,
    label: rule.label,
    tax: rule.tax,
    treatment: rule.treatment,
    officialCode: rule.officialCode,
    ratePercent: rule.ratePercent,
    base: fix(base, p),
    taxAmount: fix(t, p),
  }));

  const issues = computed.flatMap((c) => c.issues);
  return {
    engineVersion: ENGINE_VERSION,
    roundingPolicy: ctx.rounding.id,
    fiscalDate: ctx.fiscalDate,
    lines: computed.map((c) => c.result),
    byCategory,
    totals: { subtotal: fix(subtotal, p), discount: fix(discount, p), net: fix(net, p), tax: fix(tax, p), total: fix(net.plus(tax), p) },
    issues,
    issuable: !issues.some((i) => i.severity === "error"),
    explanations: computed.map((c) => c.explanation),
    rulesUsed: [...rulesUsed.values()],
  };
}
