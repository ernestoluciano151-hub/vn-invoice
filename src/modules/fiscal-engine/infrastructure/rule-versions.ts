/**
 * Histórico das versões das regras fiscais (`fiscal_rule_versions`, só de acrescentar; doc. 06 §4).
 * Regras globais da plataforma: usa o cliente base, nunca o de uma empresa. Gravar uma versão NÃO muda o
 * catálogo em uso nem activa nada: o estado da regra é o que vier no retrato (validado antes de gravar).
 */
import type { Prisma, PrismaClient } from "../../../generated/prisma/client.ts";
import { fiscalRuleShapeErrors } from "../domain/rule-schema.ts";
import type { FiscalRule } from "../domain/types.ts";

export class FiscalRuleVersionError extends Error {
  override name = "FiscalRuleVersionError";
}

type Db = Pick<PrismaClient, "fiscalRuleVersion">;

export async function recordFiscalRuleVersion(db: Db, input: { rule: FiscalRule; author: string; reason: string }) {
  const errors = fiscalRuleShapeErrors(input.rule);
  if (errors.length) throw new FiscalRuleVersionError(`Regra ${input.rule.id} inválida: ${errors.join(" ")}`);
  if (!input.author.trim()) throw new FiscalRuleVersionError("Indique quem grava a versão.");
  if (!input.reason.trim()) throw new FiscalRuleVersionError("Indique o motivo da versão.");
  return db.fiscalRuleVersion.create({
    data: {
      ruleId: input.rule.id,
      version: input.rule.version,
      author: input.author,
      reason: input.reason,
      snapshot: JSON.parse(JSON.stringify(input.rule)) as Prisma.InputJsonValue,
    },
  });
}

/** Versões de uma regra, da mais antiga para a mais recente. */
export async function listFiscalRuleVersions(db: Db, ruleId: string) {
  return db.fiscalRuleVersion.findMany({ where: { ruleId }, orderBy: { version: "asc" } });
}
