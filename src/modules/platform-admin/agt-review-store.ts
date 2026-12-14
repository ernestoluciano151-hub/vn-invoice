/**
 * Revisão AGT no backoffice (F8): lê, de todas as empresas, o que a tarefa deixou para revisão. Só o
 * PLATFORM_ADMIN (`agt.review.read`), como a chave AGT. Só leitura: nada aqui muda estados nem apaga registos.
 *
 * Não lê corpos assinados, chaves nem credenciais: só o número do documento, o estado, a decisão e os erros
 * oficiais da resposta (`agt/submission/review.ts`). Os casos são poucos (só as empresas do ensaio); cada lista
 * mostra no máximo os 100 mais recentes.
 *
 * Recebe a base por parâmetro (testes de integração); a página passa o cliente da aplicação.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { buildAgtReview, REVIEW_CHECK_DECISIONS, REVIEW_WAITING_STATES, type AgtReviewRows, type AgtReviewView } from "../agt/submission/review.ts";

type Db = Pick<PrismaClient, "$queryRaw" | "agtSubmission">;

export const AGT_REVIEW_LIMIT = 100;

export async function agtReviewView(db: Db): Promise<AgtReviewView> {
  const waiting = [...REVIEW_WAITING_STATES];
  const decisions = [...REVIEW_CHECK_DECISIONS];

  const [abandoned, latestChecks, listDifferences, pendingDays] = await Promise.all([
    db.agtSubmission.findMany({
      where: { status: "gave_up", documents: { some: { document: { agtState: { in: waiting } } } } },
      orderBy: { createdAt: "desc" },
      take: AGT_REVIEW_LIMIT,
      select: {
        tenantId: true,
        environment: true,
        submissionUuid: true,
        taxRegistrationNumber: true,
        requestId: true,
        sendAttempts: true,
        pollAttempts: true,
        createdAt: true,
        tenant: { select: { name: true } },
        documents: { orderBy: { documentNo: "asc" }, select: { documentNo: true, document: { select: { agtState: true } } } },
      },
    }),
    // A consulta mais recente de cada documento; só interessam as que não o confirmaram e com ele ainda à espera.
    db.$queryRaw<AgtReviewRows["latestChecks"]>`
      select * from (
        select distinct on (c.tenant_id, c.document_id)
          c.tenant_id as "tenantId", o.name as "companyName", c.environment, c.document_no as "documentNo",
          d.agt_state as "agtState", c.decision, c.origin, c.http_status as "httpStatus",
          c.response_body as "responseBody", c.created_at as "createdAt"
        from agt_document_check c
        join document d on d.tenant_id = c.tenant_id and d.id = c.document_id
        join organization o on o.id = c.tenant_id
        order by c.tenant_id, c.document_id, c.created_at desc
      ) latest
      where latest.decision = any(${decisions}::text[]) and latest."agtState" = any(${waiting}::text[])
      order by latest."createdAt" desc
      limit ${AGT_REVIEW_LIMIT}`,
    db.$queryRaw<AgtReviewRows["listDifferences"]>`
      select l.tenant_id as "tenantId", o.name as "companyName", l.environment,
        l.tax_registration_number as "taxRegistrationNumber", to_char(l.document_date, 'YYYY-MM-DD') as "documentDate",
        l.differences, l.created_at as "createdAt"
      from agt_document_list_check l
      join organization o on o.id = l.tenant_id
      where l.outcome = 'complete' and jsonb_array_length(l.differences) > 0
      order by l.document_date desc, l.created_at desc
      limit ${AGT_REVIEW_LIMIT}`,
    db.$queryRaw<AgtReviewRows["pendingDays"]>`
      select l.tenant_id as "tenantId", o.name as "companyName", l.environment,
        l.tax_registration_number as "taxRegistrationNumber", to_char(l.document_date, 'YYYY-MM-DD') as "documentDate",
        count(*)::int as attempts, (array_agg(l.stop_reason order by l.created_at desc))[1] as "lastReason",
        max(l.created_at) as "lastAt"
      from agt_document_list_check l
      join organization o on o.id = l.tenant_id
      where l.outcome = 'incomplete'
        and not exists (
          select 1 from agt_document_list_check done
          where done.tenant_id = l.tenant_id and done.environment = l.environment
            and done.tax_registration_number = l.tax_registration_number
            and done.document_date = l.document_date and done.outcome = 'complete')
      group by l.tenant_id, o.name, l.environment, l.tax_registration_number, l.document_date
      order by l.document_date desc
      limit ${AGT_REVIEW_LIMIT}`,
  ]);

  return buildAgtReview({
    abandoned: abandoned.map((s) => ({
      tenantId: s.tenantId,
      companyName: s.tenant.name,
      environment: s.environment,
      submissionUuid: s.submissionUuid,
      taxRegistrationNumber: s.taxRegistrationNumber,
      requestId: s.requestId,
      sendAttempts: s.sendAttempts,
      pollAttempts: s.pollAttempts,
      createdAt: s.createdAt,
      documents: s.documents.map((d) => ({ documentNo: d.documentNo, agtState: d.document.agtState })),
    })),
    latestChecks,
    listDifferences,
    pendingDays,
  });
}
