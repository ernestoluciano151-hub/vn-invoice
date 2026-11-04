/**
 * Catálogo de planos lido da base de dados (docs/consolidacao/04 §8). Só servidor.
 * Para cada nível vale a versão mais recente que não está retirada; as privadas (ENTERPRISE de uma empresa)
 * só entram para essa empresa. O estado do catálogo é o da versão mais recente: «published» só quando
 * todas as versões em uso estão publicadas.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { ALLOWED_DURATIONS, isPlanLimits, type CatalogPlan, type Duration, type PlanCatalog, type PlanCode } from "./domain/catalog.ts";

type Db = Pick<PrismaClient, "planVersion">;

export type LoadedPlan = CatalogPlan & { versionId: string; version: number; status: string };

/** `forSale`: só versões publicadas (as que se podem pedir); sem isso, também o rascunho em preparação. */
export async function loadPlans(db: Db, tenantId: string | null = null, opts: { forSale?: boolean } = {}): Promise<LoadedPlan[]> {
  const rows = await db.planVersion.findMany({
    where: { status: opts.forSale ? "published" : { not: "retired" }, OR: [{ tenantId: null }, ...(tenantId ? [{ tenantId }] : [])] },
    include: { plan: true, prices: true },
    orderBy: [{ version: "desc" }],
  });
  const order: PlanCode[] = ["START", "ESSENCIAL", "PRO", "MAX", "ENTERPRISE"];
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    // Uma versão privada desta empresa ganha à pública do mesmo nível.
    const current = latest.get(row.planCode);
    if (!current || (row.tenantId && !current.tenantId)) latest.set(row.planCode, row);
  }
  return order
    .map((code) => latest.get(code))
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .map((row) => {
      const code = row.planCode as PlanCode;
      const prices: Partial<Record<Duration, string>> = {};
      for (const p of row.prices) {
        if (ALLOWED_DURATIONS[code].includes(p.duration as Duration)) prices[p.duration as Duration] = p.amount.toFixed(2);
      }
      return {
        code,
        name: row.plan.name,
        prices,
        limits: isPlanLimits(row.limits) ? row.limits : null,
        versionId: row.id,
        version: row.version,
        status: row.status,
      };
    });
}

export async function loadCatalog(db: Db, tenantId: string | null = null): Promise<PlanCatalog> {
  const plans = await loadPlans(db, tenantId);
  return {
    version: Math.max(0, ...plans.map((p) => p.version)),
    status: plans.length > 0 && plans.every((p) => p.status === "published") ? "published" : "draft",
    decidedAt: "",
    plans: plans.map(({ code, name, prices, limits }) => ({ code, name, prices, limits })),
  };
}
