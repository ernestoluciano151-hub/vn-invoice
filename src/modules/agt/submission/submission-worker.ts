/**
 * Tarefa de submissão à AGT (infraestrutura; D-41, docs/agt/plano-homologacao.md passo 2, F2 e F3).
 *
 * Três passos, cada um seguro com várias instâncias a correr ao mesmo tempo:
 * 1. `prepare`: junta os documentos «issued_pending_submission» em pedidos de até 30, da mesma empresa, do mesmo
 *    NIF e do ambiente configurado; assina o pedido e guarda-o tal como vai sair (`agt_submission`). Os documentos
 *    ficam bloqueados (`FOR UPDATE SKIP LOCKED`) e a base recusa um documento que já está noutro pedido por acabar.
 * 2. `processDue` envia os pedidos por enviar: o mesmo submissionUUID e o mesmo corpo em cada tentativa, porque a
 *    AGT devolve o requestID original de um pedido repetido [DOC]. Recebido o requestID, os documentos passam a
 *    «submitted». Recusado na recepção, passam a «correction_required». Um erro de configuração (401, 403, 404,
 *    assinatura ou NIF) deixa o pedido parado por enviar, de 30 em 30 minutos, sem contar para o limite.
 * 3. `processDue` consulta o estado com `obterEstado` (docs/agt/status-polling.md) até ao resultado final.
 *
 * 4. `reconcile` (F8) consulta com `consultarFactura`, no máximo uma vez por dia cada um, os documentos que ficaram
 *    sem resultado: os de pedidos abandonados e os que o resultado final deixou por resolver (E09 ou fora da lista).
 *    Cada consulta fica em `agt_document_check`; só a validação (V ou P) muda o estado (`document-check.ts`).
 * 5. `reconcileLists` (F8 parte 2) pede uma vez por dia a lista dos documentos emitidos de cada dia já assente
 *    (`listarFacturas`) e compara-a com os nossos (`document-list-check.ts`). Cada dia fica em
 *    `agt_document_list_check`; as diferenças vão a revisão e nenhum estado muda.
 *
 * Cada troca com a AGT fica em `agt_submission_event` (só de acrescentar). Cada linha é reservada por uma volta
 * (`claimed_until`); se o processo cair a meio, outra volta retoma-a quando a reserva acaba.
 *
 * Só corre nos ambientes reais (homologação ou produção) e nunca em produção enquanto o objecto da jwsSignature
 * do registarFactura não estiver confirmado (P-AGT-03): `assertServiceAllowed` recusa logo ao criar a tarefa.
 * Nada aqui decide impostos nem totais: o documento chega já convertido pela `AgtDocumentSource` (F4).
 */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../../../generated/prisma/client.ts";
import { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { AgtConfigError, assertServiceAllowed, type AgtConfig } from "../config/environments.ts";
import { AgtHttpClient, type AgtHttpResult, type FetchLike } from "../http/client.ts";
import type { SoftwareKeyProvider, TaxpayerKeyProvider } from "../keys/key-provider.ts";
import { MAX_DOCUMENTS_PER_REQUEST, type IssuedDocumentForAgt } from "../mapping/register-invoice.ts";
import { todayInLuanda } from "../../invoicing/config/commercial-terms.ts";
import { daysToList, LIST_RETRY_INTERVAL_MS } from "./document-list.ts";
import { listDayAtAgt } from "./document-list-check.ts";
import { DEFAULT_POLLING_POLICY, type PollingPolicy } from "../polling/backoff.ts";
import { AgtConversionError } from "./stored-document-source.ts";
import { AUTOMATIC_CHECK_INTERVAL_MS } from "./consult.ts";
import { checkDocumentAtAgt } from "./document-check.ts";
import { buildRegisterInvoiceRequest, buildStatusRequest, type SigningContext } from "./request-builder.ts";
import {
  DEFAULT_SEND_POLICY,
  decideAfterPoll,
  decideAfterSend,
  documentStateAfterFinal,
  refusalErrorsFor,
  storedErrors,
  type SubmissionStatus,
} from "./outcomes.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;
export type TenantTx = Parameters<Parameters<TenantClient["$transaction"]>[0]>[0];

/**
 * Converte os documentos guardados no objecto que a AGT recebe (a verdadeira é `createStoredDocumentSource`,
 * F4). Devolve um por id, com o `documentNo` igual ao `agt_document_no` gravado. Lança erro se um documento não
 * puder ser convertido.
 */
export type AgtDocumentSource = (tx: TenantTx, tenantId: string, documentIds: readonly string[]) => Promise<IssuedDocumentForAgt[]>;

export type AgtSubmissionWorkerDeps = {
  config: AgtConfig;
  softwareKeys: SoftwareKeyProvider;
  taxpayerKeys: TaxpayerKeyProvider;
  documents: AgtDocumentSource;
  /**
   * Só estas empresas, se indicadas. No ensaio em homologação, só a empresa de teste sai para a AGT; nos testes,
   * só as empresas do teste (a base de testes guarda documentos de outras execuções).
   */
  tenantIds?: readonly string[];
  fetch?: FetchLike;
  now?: () => Date;
  random?: () => number;
  sendPolicy?: PollingPolicy;
  pollPolicy?: PollingPolicy;
  log?: (message: string) => void;
};

type Candidate = { tenant_id: string; tax_registration_number: string; id: string };

type Claimed = {
  tenant_id: string;
  id: string;
  status: SubmissionStatus;
  submission_uuid: string;
  tax_registration_number: string;
  request_body: Record<string, unknown>;
  request_id: string | null;
  send_attempts: number;
  poll_attempts: number;
  config_pauses: number;
};

export type PrepareSummary = { submissions: number; documents: number; skipped: number };
export type ReconcileSummary = { checked: number; validated: number; review: number; retry: number; skipped: number };
export type ListReconcileSummary = { days: number; complete: number; incomplete: number; differences: number; skipped: number };
export type ProcessSummary = {
  accepted: number;
  refused: number;
  finished: number;
  cancelled: number;
  retried: number;
  /** Envios parados por um erro de configuração (ficam por enviar, sem contar para o limite). */
  paused: number;
  gaveUp: number;
};

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/** Só o nome do erro e uma mensagem curta: nunca corpos, chaves nem credenciais. */
function short(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "erro desconhecido";
}

export function createAgtSubmissionWorker(db: PrismaClient, deps: AgtSubmissionWorkerDeps) {
  const { config } = deps;
  if (config.environment !== "homologation" && config.environment !== "production") {
    throw new AgtConfigError("A tarefa de submissão só corre em homologação ou produção.");
  }
  assertServiceAllowed(config, "registarFactura");
  assertServiceAllowed(config, "obterEstado");
  const environment = config.environment;
  const client = new AgtHttpClient(config, deps.fetch);
  const now = deps.now ?? (() => new Date());
  const random = deps.random ?? Math.random;
  const sendPolicy = deps.sendPolicy ?? DEFAULT_SEND_POLICY;
  const pollPolicy = deps.pollPolicy ?? DEFAULT_POLLING_POLICY;
  const log = deps.log ?? ((message: string) => console.error(`[agt] ${message}`));
  // A reserva cobre uma troca com a AGT (o tempo limite) e a gravação do resultado.
  const leaseMs = 2 * config.timeoutMs + 30_000;
  const onlyTenants = deps.tenantIds ? [...deps.tenantIds] : null;

  async function signingContext(tenantId: string, nif: string, uuid?: string): Promise<SigningContext> {
    return {
      config,
      softwareKey: await deps.softwareKeys.getSoftwareKey(),
      taxpayerKey: await deps.taxpayerKeys.getTaxpayerKey(tenantId, nif),
      taxRegistrationNumber: nif,
      now,
      ...(uuid ? { uuid: () => uuid } : {}),
    };
  }

  /**
   * Documentos à espera de um pedido: «issued_pending_submission», da série deste ambiente, sem pedido por acabar.
   * Um pedido abandonado deixa de prender um documento quando a equipa o liberta (`agt_submission_release`).
   */
  async function candidates(limit: number): Promise<Candidate[]> {
    return db.$queryRaw<Candidate[]>`
      select d.tenant_id, s.tax_registration_number, d.id
      from document d
      join agt_series s on s.tenant_id = d.tenant_id and s.id = d.agt_series_id
      where d.agt_state = 'issued_pending_submission'
        and s.environment = ${environment}
        and (${onlyTenants}::text[] is null or d.tenant_id = any(${onlyTenants}::text[]))
        and not exists (
          select 1 from agt_submission_document sd
          join agt_submission sub on sub.tenant_id = sd.tenant_id and sub.id = sd.submission_id
          where sd.tenant_id = d.tenant_id and sd.document_id = d.id
            and (sub.status in ('to_send', 'to_poll')
                 or (sub.status = 'gave_up' and not exists (
                   select 1 from agt_submission_release r
                   where r.tenant_id = sd.tenant_id and r.submission_id = sd.submission_id and r.document_id = sd.document_id))))
      order by d.tenant_id, s.tax_registration_number, d.issued_at, d.agt_number
      limit ${limit}`;
  }

  /** Um pedido para um grupo (mesma empresa e NIF). Devolve quantos documentos levou (0 = nenhum). */
  async function createSubmission(tenantId: string, nif: string, ids: readonly string[]): Promise<number> {
    const scoped = scopedToTenant(db, tenantId);
    return scoped.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string; agt_document_no: string }[]>`
        select id, agt_document_no from document
        where tenant_id = ${tenantId} and id = any(${ids as string[]}::text[]) and agt_state = 'issued_pending_submission'
        order by issued_at, agt_number
        for update skip locked`;
      if (locked.length === 0) return 0;
      const docs = await deps.documents(tx, tenantId, locked.map((d) => d.id));
      const expected = new Map(locked.map((d) => [d.id, d.agt_document_no]));
      if (docs.length !== locked.length || docs.some((d) => ![...expected.values()].includes(d.documentNo))) {
        throw new Error("A conversão dos documentos não devolveu os documentos pedidos.");
      }
      const submissionUuid = randomUUID();
      const body = buildRegisterInvoiceRequest(docs, await signingContext(tenantId, nif, submissionUuid));
      const submission = await tx.agtSubmission.create({
        data: {
          tenantId,
          environment,
          taxRegistrationNumber: nif,
          submissionUuid,
          requestBody: asJson(body),
          status: "to_send",
          nextActionAt: now(),
        },
        select: { id: true },
      });
      await tx.agtSubmissionDocument.createMany({
        data: locked.map((d) => ({ tenantId, submissionId: submission.id, documentId: d.id, documentNo: d.agt_document_no })),
      });
      return locked.length;
    });
  }

  async function prepare(limit = 300): Promise<PrepareSummary> {
    const summary: PrepareSummary = { submissions: 0, documents: 0, skipped: 0 };
    const groups = new Map<string, { tenantId: string; nif: string; ids: string[] }>();
    for (const c of await candidates(limit)) {
      const key = `${c.tenant_id}\u0000${c.tax_registration_number}`;
      const group = groups.get(key) ?? { tenantId: c.tenant_id, nif: c.tax_registration_number, ids: [] };
      group.ids.push(c.id);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      for (let i = 0; i < group.ids.length; i += MAX_DOCUMENTS_PER_REQUEST) {
        let ids = group.ids.slice(i, i + MAX_DOCUMENTS_PER_REQUEST);
        // Um documento que não se converte não prende os outros: o pedido faz-se uma vez mais sem ele.
        for (let round = 0; round < 2 && ids.length > 0; round += 1) {
          try {
            const count = await createSubmission(group.tenantId, group.nif, ids);
            if (count > 0) {
              summary.submissions += 1;
              summary.documents += count;
            }
            summary.skipped += ids.length - count;
            break;
          } catch (error) {
            // Os documentos continuam à espera; a próxima volta tenta outra vez.
            log(`não foi possível preparar um pedido de ${ids.length} documento(s) da empresa ${group.tenantId}: ${short(error)}`);
            const refused = error instanceof AgtConversionError && round === 0 ? new Set(error.failures.map((f) => f.documentId)) : null;
            const rest = refused ? ids.filter((id) => !refused.has(id)) : [];
            summary.skipped += ids.length - rest.length;
            ids = rest;
          }
        }
      }
    }
    return summary;
  }

  /** Reserva até `limit` pedidos prontos (por enviar ou por consultar) e conta a tentativa. */
  async function claim(limit: number): Promise<Claimed[]> {
    const at = now();
    const until = new Date(at.getTime() + leaseMs);
    return db.$queryRaw<Claimed[]>`
      update agt_submission set
        claimed_until = ${until},
        send_attempts = send_attempts + (case when status = 'to_send' then 1 else 0 end),
        poll_attempts = poll_attempts + (case when status = 'to_poll' then 1 else 0 end),
        updated_at = ${at}
      where (tenant_id, id) in (
        select tenant_id, id from agt_submission
        where environment = ${environment}
          and (${onlyTenants}::text[] is null or tenant_id = any(${onlyTenants}::text[]))
          and status in ('to_send', 'to_poll')
          and next_action_at <= ${at}
          and (claimed_until is null or claimed_until <= ${at})
        order by next_action_at
        limit ${limit}
        for update skip locked)
      returning tenant_id, id, status, submission_uuid, tax_registration_number, request_body, request_id, send_attempts, poll_attempts, config_pauses`;
  }

  async function recordExchange(tx: TenantTx, row: Claimed, service: "registarFactura" | "obterEstado", requestBody: unknown, result: AgtHttpResult) {
    await tx.agtSubmissionEvent.create({
      data: {
        tenantId: row.tenant_id,
        submissionId: row.id,
        service,
        requestBody: asJson(requestBody),
        outcome: result.kind,
        httpStatus: result.kind === "ok" || result.kind === "agt_error" ? result.status : null,
        responseBody: result.kind === "ok" || result.kind === "agt_error" ? asJson(result.body ?? null) : undefined,
      },
    });
  }

  /** Muda o estado AGT dos documentos do pedido que ainda estão num dos estados `from`. */
  async function moveDocuments(tx: TenantTx, submissionId: string, from: string[], to: string, only?: string[]) {
    const links = await tx.agtSubmissionDocument.findMany({ where: { submissionId }, select: { documentId: true } });
    const ids = links.map((l) => l.documentId).filter((id) => !only || only.includes(id));
    if (ids.length === 0) return;
    await tx.document.updateMany({ where: { id: { in: ids }, agtState: { in: from } }, data: { agtState: to } });
  }

  async function send(row: Claimed, summary: ProcessSummary) {
    const result = await client.post("registarFactura", row.request_body);
    // Os envios parados por configuração não contam para o limite de tentativas.
    const decision = decideAfterSend(result, row.send_attempts - row.config_pauses, sendPolicy, random);
    const key = { tenantId_id: { tenantId: row.tenant_id, id: row.id } };
    await scopedToTenant(db, row.tenant_id).$transaction(async (tx) => {
      await recordExchange(tx, row, "registarFactura", row.request_body, result);
      switch (decision.kind) {
        case "accepted":
          await tx.agtSubmission.update({
            where: key,
            data: { status: "to_poll", requestId: decision.requestId, nextActionAt: new Date(now().getTime() + decision.firstPollInMs), claimedUntil: null, pausedReason: null },
          });
          await moveDocuments(tx, row.id, ["issued_pending_submission"], "submitted");
          summary.accepted += 1;
          return;
        case "refused": {
          await tx.agtSubmission.update({
            where: key,
            data: { status: "refused", claimedUntil: null, pausedReason: null },
          });
          const links = await tx.agtSubmissionDocument.findMany({ where: { submissionId: row.id } });
          for (const link of links) {
            await tx.agtSubmissionDocument.update({
              where: { tenantId_submissionId_documentId: { tenantId: row.tenant_id, submissionId: row.id, documentId: link.documentId } },
              data: { errors: asJson(storedErrors(refusalErrorsFor(link.documentNo, decision.errors))) },
            });
          }
          await moveDocuments(tx, row.id, ["issued_pending_submission"], "correction_required");
          summary.refused += 1;
          log(`pedido ${row.submission_uuid} recusado na recepção: ${decision.errors.map((e) => e.code).join(", ") || "sem lista de erros"}`);
          return;
        }
        case "retry":
          await tx.agtSubmission.update({
            where: key,
            data: { nextActionAt: new Date(now().getTime() + decision.delayMs), claimedUntil: null, pausedReason: null },
          });
          summary.retried += 1;
          return;
        case "paused":
          await tx.agtSubmission.update({
            where: key,
            data: { nextActionAt: new Date(now().getTime() + decision.delayMs), claimedUntil: null, configPauses: { increment: 1 }, pausedReason: decision.reason },
          });
          summary.paused += 1;
          log(`pedido ${row.submission_uuid} parado por configuração (${decision.reason}); tenta outra vez dentro de 30 minutos`);
          return;
        case "give_up":
          await tx.agtSubmission.update({
            where: key,
            data: { status: "gave_up", claimedUntil: null, pausedReason: null, updatedAt: now() },
          });
          summary.gaveUp += 1;
          log(`pedido ${row.submission_uuid} abandonado no envio (${decision.reason}); falta a reconciliação`);
      }
    });
  }

  async function poll(row: Claimed, summary: ProcessSummary) {
    const key = { tenantId_id: { tenantId: row.tenant_id, id: row.id } };
    let requestBody: Record<string, unknown>;
    try {
      requestBody = buildStatusRequest(row.request_id!, await signingContext(row.tenant_id, row.tax_registration_number));
    } catch (error) {
      // Sem chave não há consulta: conta como uma tentativa falhada.
      const decision = decideAfterPoll({ kind: "network_error", message: "sem chave" }, row.poll_attempts, pollPolicy, random);
      await scopedToTenant(db, row.tenant_id).agtSubmission.update({
        where: key,
        data: decision.kind === "retry" ? { nextActionAt: new Date(now().getTime() + decision.delayMs), claimedUntil: null } : { status: "gave_up", claimedUntil: null, updatedAt: now() },
      });
      log(`pedido ${row.submission_uuid}: não foi possível assinar a consulta de estado (${short(error)})`);
      if (decision.kind === "retry") summary.retried += 1;
      else summary.gaveUp += 1;
      return;
    }
    const result = await client.post("obterEstado", requestBody);
    const decision = decideAfterPoll(result, row.poll_attempts, pollPolicy, random);
    await scopedToTenant(db, row.tenant_id).$transaction(async (tx) => {
      await recordExchange(tx, row, "obterEstado", requestBody, result);
      switch (decision.kind) {
        case "final": {
          const links = await tx.agtSubmissionDocument.findMany({ where: { submissionId: row.id } });
          const byNo = new Map(decision.documents.map((d) => [d.documentNo, d]));
          for (const link of links) {
            const entry = byNo.get(link.documentNo);
            if (!entry) {
              log(`pedido ${row.submission_uuid}: o documento ${link.documentNo} não veio no resultado; falta a reconciliação`);
              continue;
            }
            await tx.agtSubmissionDocument.update({
              where: { tenantId_submissionId_documentId: { tenantId: row.tenant_id, submissionId: row.id, documentId: link.documentId } },
              data: { documentStatus: entry.status, errors: entry.errors.length ? asJson(storedErrors(entry.errors)) : undefined },
            });
            const next = documentStateAfterFinal(entry);
            if (next) await moveDocuments(tx, row.id, ["submitted", "pending_validation"], next, [link.documentId]);
            else log(`pedido ${row.submission_uuid}: o documento ${link.documentNo} fica para a reconciliação (estado ${entry.status ?? "desconhecido"})`);
          }
          await tx.agtSubmission.update({ where: key, data: { status: "done", resultCode: decision.resultCode, claimedUntil: null } });
          summary.finished += 1;
          return;
        }
        case "cancelled":
          // [HIP] resultCode 9: não houve rejeição; os documentos voltam a esperar e saem num pedido novo.
          await tx.agtSubmission.update({ where: key, data: { status: "cancelled", resultCode: 9, claimedUntil: null } });
          await moveDocuments(tx, row.id, ["submitted", "pending_validation"], "issued_pending_submission");
          summary.cancelled += 1;
          log(`pedido ${row.submission_uuid} cancelado pela AGT (resultCode 9); os documentos voltam a esperar`);
          return;
        case "retry":
          await tx.agtSubmission.update({ where: key, data: { nextActionAt: new Date(now().getTime() + decision.delayMs), claimedUntil: null } });
          if (decision.agtSaysPending) await moveDocuments(tx, row.id, ["submitted"], "pending_validation");
          summary.retried += 1;
          return;
        case "give_up":
          await tx.agtSubmission.update({ where: key, data: { status: "gave_up", claimedUntil: null, updatedAt: now() } });
          summary.gaveUp += 1;
          log(`pedido ${row.submission_uuid} abandonado na consulta de estado (${decision.reason}); falta a reconciliação`);
      }
    });
  }

  async function processDue(limit = 20): Promise<ProcessSummary> {
    const summary: ProcessSummary = { accepted: 0, refused: 0, finished: 0, cancelled: 0, retried: 0, paused: 0, gaveUp: 0 };
    for (const row of await claim(limit)) {
      try {
        if (row.status === "to_send") await send(row, summary);
        else await poll(row, summary);
      } catch (error) {
        // A reserva acaba sozinha e outra volta retoma o pedido.
        log(`pedido ${row.submission_uuid}: a volta falhou (${short(error)})`);
      }
    }
    return summary;
  }

  /**
   * Documentos sem resultado que a reconciliação consulta: com número da AGT deste ambiente, ainda à espera
   * («issued_pending_submission», «submitted» ou «pending_validation»), num pedido abandonado ou num pedido acabado
   * que os deixou por resolver, e sem consulta automática ou manual nas últimas 24 horas.
   */
  async function reconcileCandidates(limit: number): Promise<{ tenant_id: string; id: string }[]> {
    const since = new Date(now().getTime() - AUTOMATIC_CHECK_INTERVAL_MS);
    return db.$queryRaw<{ tenant_id: string; id: string }[]>`
      select d.tenant_id, d.id
      from document d
      join agt_series s on s.tenant_id = d.tenant_id and s.id = d.agt_series_id
      where s.environment = ${environment}
        and (${onlyTenants}::text[] is null or d.tenant_id = any(${onlyTenants}::text[]))
        and d.agt_state in ('issued_pending_submission', 'submitted', 'pending_validation')
        and exists (
          select 1 from agt_submission_document sd
          join agt_submission sub on sub.tenant_id = sd.tenant_id and sub.id = sd.submission_id
          where sd.tenant_id = d.tenant_id and sd.document_id = d.id and sub.status in ('gave_up', 'done'))
        and not exists (
          select 1 from agt_submission_document sd
          join agt_submission sub on sub.tenant_id = sd.tenant_id and sub.id = sd.submission_id
          where sd.tenant_id = d.tenant_id and sd.document_id = d.id and sub.status in ('to_send', 'to_poll'))
        and not exists (
          select 1 from agt_document_check c
          where c.tenant_id = d.tenant_id and c.document_id = d.id and c.created_at > ${since})
      order by d.created_at
      limit ${limit}`;
  }

  async function reconcile(limit = 50): Promise<ReconcileSummary> {
    const summary: ReconcileSummary = { checked: 0, validated: 0, review: 0, retry: 0, skipped: 0 };
    const checkDeps = { config, softwareKeys: deps.softwareKeys, taxpayerKeys: deps.taxpayerKeys, fetch: deps.fetch, now, log };
    for (const row of await reconcileCandidates(limit)) {
      try {
        const result = await checkDocumentAtAgt(scopedToTenant(db, row.tenant_id), row.tenant_id, row.id, checkDeps, { origin: "automatic" });
        if (result.kind !== "checked") {
          summary.skipped += 1;
          continue;
        }
        summary.checked += 1;
        if (result.decision.kind === "validated") summary.validated += 1;
        else if (result.decision.kind === "retry") {
          summary.retry += 1;
          // A AGT pediu para abrandar (ou não responde): o resto fica para a volta de amanhã.
          break;
        } else summary.review += 1;
      } catch (error) {
        summary.skipped += 1;
        log(`reconciliação de um documento falhou (${short(error)})`);
      }
    }
    return summary;
  }

  /**
   * Empresas e NIF com séries deste ambiente, com o dia (Luanda) da primeira série: antes dela não há nada nosso a
   * comparar.
   */
  async function listTargets(): Promise<{ tenant_id: string; tax_registration_number: string; first_day: string }[]> {
    return db.$queryRaw<{ tenant_id: string; tax_registration_number: string; first_day: string }[]>`
      select tenant_id, tax_registration_number,
        to_char(min(created_at) at time zone 'Africa/Luanda', 'YYYY-MM-DD') as first_day
      from agt_series
      where environment = ${environment}
        and (${onlyTenants}::text[] is null or tenant_id = any(${onlyTenants}::text[]))
      group by tenant_id, tax_registration_number
      order by tenant_id, tax_registration_number`;
  }

  async function reconcileLists(): Promise<ListReconcileSummary> {
    const summary: ListReconcileSummary = { days: 0, complete: 0, incomplete: 0, differences: 0, skipped: 0 };
    const checkDeps = { config, softwareKeys: deps.softwareKeys, taxpayerKeys: deps.taxpayerKeys, fetch: deps.fetch, now, log };
    const today = todayInLuanda(now());
    const since = new Date(now().getTime() - LIST_RETRY_INTERVAL_MS);
    for (const target of await listTargets()) {
      const tenantDb = scopedToTenant(db, target.tenant_id);
      const previous = await tenantDb.agtDocumentListCheck.findMany({
        where: { environment, taxRegistrationNumber: target.tax_registration_number },
        select: { documentDate: true, outcome: true, createdAt: true },
      });
      const day = (d: Date) => d.toISOString().slice(0, 10);
      const done = new Set(previous.filter((p) => p.outcome === "complete").map((p) => day(p.documentDate)));
      const tried = new Set(previous.filter((p) => p.createdAt > since).map((p) => day(p.documentDate)));
      for (const listDay of daysToList(today, target.first_day, done, tried)) {
        summary.days += 1;
        try {
          const result = await listDayAtAgt(tenantDb, target.tenant_id, target.tax_registration_number, listDay, checkDeps);
          if (result.kind === "no_key") {
            summary.skipped += 1;
            break;
          }
          if (result.kind === "complete") {
            summary.complete += 1;
            summary.differences += result.differences.length;
            continue;
          }
          summary.incomplete += 1;
          // A AGT pediu para abrandar (ou não responde): o resto fica para amanhã.
          if (result.stop === "all") return summary;
          if (result.stop === "tenant") break;
        } catch (error) {
          summary.skipped += 1;
          log(`lista de ${listDay} falhou (${short(error)})`);
          break;
        }
      }
    }
    return summary;
  }

  return {
    prepare,
    processDue,
    reconcile,
    reconcileLists,
    /** Uma volta: prepara os pedidos novos e trata dos que estão prontos. */
    async tick() {
      const prepared = await prepare();
      const processed = await processDue();
      return { prepared, processed };
    },
  };
}

export type AgtSubmissionWorker = ReturnType<typeof createAgtSubmissionWorker>;
