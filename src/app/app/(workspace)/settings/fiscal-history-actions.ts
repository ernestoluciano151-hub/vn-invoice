"use server";

/**
 * Histórico do perfil fiscal (D-30, decisões de 04/11/2026 §5) em Configurações › Empresa. Só leitura: a tabela
 * é só de acrescentar e nada aqui a altera. Ver pede `settings:view` (proprietário e administrador); a quem não
 * tem, devolve `null` e o cartão não aparece. A empresa vem sempre da sessão.
 */
import { prisma } from "@/lib/server/prisma";
import { ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { describeFiscalChange, isFiscalChangeList, type FiscalChangeLine } from "@/modules/company/domain/fiscal-changes";
import { CATALOG_V1 } from "@/modules/fiscal-engine/catalog/catalog-v1";

/** Quantas alterações se mostram, das mais recentes para as mais antigas. (Um ficheiro "use server" só exporta funções.) */
const FISCAL_HISTORY_LIMIT = 50;

export type FiscalHistoryEntry = { id: string; at: string; who: string; lines: FiscalChangeLine[] };
export type FiscalHistoryView = { entries: FiscalHistoryEntry[]; hasMore: boolean };

const ruleLabel = (ruleId: string) => CATALOG_V1.find((r) => r.id === ruleId)?.label;

export async function loadFiscalHistory(): Promise<ActionResult<FiscalHistoryView | null>> {
  const guard = await tenantAction("tenant", "view");
  if (!guard.ok) return guard;
  if (!guard.value.can("settings", "view")) return ok(null);

  // Cliente preso à empresa: só vêm as linhas da empresa da sessão.
  const rows = await guard.value.db.companyFiscalChange.findMany({
    orderBy: { changedAt: "desc" },
    take: FISCAL_HISTORY_LIMIT + 1,
    select: { id: true, changedAt: true, changedBy: true, changes: true },
  });
  const shown = rows.slice(0, FISCAL_HISTORY_LIMIT);
  const userIds = [...new Set(shown.map((r) => r.changedBy))];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const name = new Map(users.map((u) => [u.id, u.name]));

  return ok({
    entries: shown.flatMap((r) =>
      isFiscalChangeList(r.changes)
        ? [{ id: r.id, at: r.changedAt.toISOString(), who: name.get(r.changedBy) || "Utilizador removido", lines: r.changes.map((c) => describeFiscalChange(c, ruleLabel)) }]
        : [],
    ),
    hasMore: rows.length > FISCAL_HISTORY_LIMIT,
  });
}
