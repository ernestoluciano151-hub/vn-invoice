/**
 * «Voltar a enviar» na Revisão AGT (F8; decisão do responsável a 15/12/2026, opção 1). Só o PLATFORM_ADMIN
 * (`agt.submission.release`), com motivo.
 *
 * Liberta os documentos de um pedido abandonado antes de chegar à AGT para saírem num pedido novo. A regra está em
 * `agt/submission/release.ts` e a base repete-a (`agt_submission_release_insert_guard`): pedido abandonado sem
 * requestID e, para cada documento à espera, uma consulta posterior ao abandono, das últimas 24 horas, com E93. O
 * pedido abandonado fica como está; nada se apaga. A auditoria da plataforma (com o motivo) e a da empresa (sem o
 * motivo interno) ficam na mesma transacção.
 *
 * Recebe a base por parâmetro (testes de integração); a acção do backoffice passa o cliente da aplicação.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { releaseEligibility } from "../agt/submission/release.ts";
import { cleanReason, TEAM_MESSAGES } from "./domain/team.ts";

type Db = Pick<PrismaClient, "$transaction">;
type AuditData = Parameters<PrismaClient["platformAuditLog"]["create"]>[0]["data"];
type AuditInput = { action: string; reason: string; metadata: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCK_PREFIX = "agt-submission-release:";

export const AGT_RELEASE_MESSAGES = {
  notFound: "Este pedido já não existe ou é de outra empresa.",
} as const;

export type AgtReleaseResult = { ok: true; documents: number } | { ok: false; error: string };

export async function releaseAbandonedSubmission(
  db: Db,
  input: { tenantId: string; submissionUuid: string; reason: unknown; actorId: string; now?: Date },
  audit: (entry: AuditInput) => AuditData,
): Promise<AgtReleaseResult> {
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: TEAM_MESSAGES.reasonRequired };
  if (!UUID.test(input.submissionUuid)) return { ok: false, error: AGT_RELEASE_MESSAGES.notFound };
  const now = input.now ?? new Date();

  return db.$transaction(async (tx) => {
    // Duas pessoas a carregar ao mesmo tempo: a segunda vê os documentos já libertados.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK_PREFIX + input.submissionUuid}))`;
    const submission = await tx.agtSubmission.findFirst({
      where: { tenantId: input.tenantId, submissionUuid: input.submissionUuid },
      select: {
        id: true,
        status: true,
        requestId: true,
        environment: true,
        updatedAt: true,
        releases: { select: { documentId: true } },
        documents: {
          orderBy: { documentNo: "asc" },
          select: {
            documentId: true,
            documentNo: true,
            document: {
              select: {
                agtState: true,
                agtChecks: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, decision: true, createdAt: true } },
              },
            },
          },
        },
      },
    });
    if (!submission) return { ok: false as const, error: AGT_RELEASE_MESSAGES.notFound };

    const decision = releaseEligibility(
      {
        status: submission.status,
        requestId: submission.requestId,
        abandonedAt: submission.updatedAt,
        documents: submission.documents.map((d) => ({
          documentId: d.documentId,
          documentNo: d.documentNo,
          agtState: d.document.agtState,
          released: submission.releases.some((r) => r.documentId === d.documentId),
          latestCheck: d.document.agtChecks[0] ?? null,
        })),
      },
      now,
    );
    if (!decision.ok) return { ok: false as const, error: decision.reason };

    await tx.agtSubmissionRelease.createMany({
      data: decision.documents.map((d) => ({
        tenantId: input.tenantId,
        submissionId: submission.id,
        documentId: d.documentId,
        documentNo: d.documentNo,
        checkId: d.checkId,
        releasedBy: input.actorId,
        reason,
        createdAt: now,
      })),
    });
    const documentNos = decision.documents.map((d) => d.documentNo);
    await tx.platformAuditLog.create({
      data: audit({
        action: "agt.submission_released",
        reason,
        metadata: { environment: submission.environment, submissionUuid: input.submissionUuid, documents: documentNos.length, documentNos },
      }),
    });
    // A empresa fica a saber que a equipa mandou os documentos outra vez, sem o motivo interno.
    await tx.auditLog.create({
      data: {
        action: "agt.submission_released",
        tenantId: input.tenantId,
        targetType: "agt_submission",
        targetId: submission.id,
        metadata: { environment: submission.environment, documents: documentNos.length, by: "platform" },
      },
    });
    return { ok: true as const, documents: documentNos.length };
  });
}
