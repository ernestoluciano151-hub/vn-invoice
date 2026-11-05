/**
 * Publicar uma versão de plano (doc. 03 §3.4 e §4, doc. 04 §8; D-04 decidido a 05/11/2026). Só o
 * PLATFORM_ADMIN (`plan.publish`). Não muda preços nem limites: passa um rascunho decidido pelo responsável a
 * publicado, uma única vez. Depois disso a base recusa qualquer alteração (gatilho `plan_versions_guard`) e a
 * versão só pode passar a retirada. A auditoria fica na mesma transacção, com o motivo.
 *
 * Recebe a base por parâmetro (testes de integração); a acção do backoffice passa o cliente da aplicação.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { cleanReason, TEAM_MESSAGES } from "./domain/team.ts";

type Db = Pick<PrismaClient, "$transaction">;
type AuditData = Parameters<PrismaClient["platformAuditLog"]["create"]>[0]["data"];

export const PUBLISH_MESSAGES = {
  notFound: "Esta versão de plano não existe.",
  notDraft: "Esta versão já foi publicada ou retirada. Uma versão publicada não muda.",
  noPrices: "Esta versão não tem preços. Só o Enterprise se vende sem preço público.",
  newerPublished: "Já está publicada uma versão mais recente deste plano.",
} as const;

export type PublishResult = { ok: true; planCode: string; version: number } | { ok: false; error: string };

export async function publishPlanVersion(
  db: Db,
  input: { id: string; reason: unknown; actorId: string; now?: Date },
  audit: (entry: { reason: string; metadata: Record<string, unknown> }) => AuditData,
): Promise<PublishResult> {
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)) return { ok: false, error: PUBLISH_MESSAGES.notFound };
  const now = input.now ?? new Date();

  return db.$transaction(async (tx) => {
    const version = await tx.planVersion.findUnique({
      where: { id: input.id },
      select: { id: true, planCode: true, version: true, status: true, tenantId: true, limits: true, prices: { select: { duration: true, amount: true } } },
    });
    if (!version) return { ok: false as const, error: PUBLISH_MESSAGES.notFound };
    if (version.status !== "draft") return { ok: false as const, error: PUBLISH_MESSAGES.notDraft };
    if (version.planCode !== "ENTERPRISE" && version.prices.length === 0) return { ok: false as const, error: PUBLISH_MESSAGES.noPrices };

    const newer = await tx.planVersion.count({
      where: { planCode: version.planCode, tenantId: version.tenantId, status: "published", version: { gt: version.version } },
    });
    if (newer > 0) return { ok: false as const, error: PUBLISH_MESSAGES.newerPublished };

    // Só passa se ainda for rascunho: dois cliques ao mesmo tempo publicam uma vez.
    const { count } = await tx.planVersion.updateMany({
      where: { id: version.id, status: "draft" },
      data: { status: "published", publishedAt: now, publishedBy: input.actorId },
    });
    if (count === 0) return { ok: false as const, error: PUBLISH_MESSAGES.notDraft };

    await tx.platformAuditLog.create({
      data: audit({
        reason,
        metadata: {
          planCode: version.planCode,
          version: version.version,
          privateFor: version.tenantId,
          limits: version.limits,
          prices: version.prices.map((p) => ({ duration: p.duration, amount: p.amount.toFixed(2) })),
        },
      }),
    });
    return { ok: true as const, planCode: version.planCode, version: version.version };
  });
}
