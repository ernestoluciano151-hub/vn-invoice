/**
 * Lista de um dia na AGT com `listarFacturas` e comparação com os nossos documentos (F8 parte 2, infraestrutura).
 * Usada pela reconciliação diária da tarefa (`reconcileLists`), só para as empresas do ensaio.
 *
 * Pede as páginas uma a uma (10 documentos por página na v2), pára no primeiro erro e grava o dia em
 * `agt_document_list_check` (só de acrescentar): completo, com as diferenças, ou incompleto, com o motivo. Nunca muda
 * o estado de um documento: as diferenças vão a revisão (decisão do responsável, 14/12/2026).
 *
 * Recebe sempre o cliente preso à empresa (`scopedToTenant`): só os documentos dessa empresa entram na comparação.
 * Nunca regista corpos, assinaturas, chaves nem credenciais no registo do servidor.
 */
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { assertServiceAllowed } from "../config/environments.ts";
import { AgtHttpClient, type AgtHttpResult } from "../http/client.ts";
import { KeyNotConfiguredError } from "../keys/key-provider.ts";
import type { DocumentCheckDeps } from "./document-check.ts";
import { buildListDocumentsRequest } from "./request-builder.ts";
import {
  compareDay,
  decideListPage,
  LIST_MAX_PAGES,
  LIST_PAGE_SIZE,
  pageCount,
  type ListDifference,
  type ListedDocument,
  type OurDocument,
} from "./document-list.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;

export type DayListResult =
  /** Sem chave para assinar: nada sai nem se grava. */
  | { kind: "no_key"; reason: string | null }
  /** Todas as páginas lidas e comparadas. */
  | { kind: "complete"; agtCount: number; differences: ListDifference[] }
  /** Parou a meio. `stop` diz se a volta deve parar (abrandar) ou só esta empresa (configuração). */
  | { kind: "incomplete"; reason: string; stop: "all" | "tenant" | "none" };

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function short(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "erro desconhecido";
}

function pageRecord(page: number, requestBody: Record<string, unknown>, result: AgtHttpResult, decision: string) {
  return {
    page,
    requestBody,
    outcome: result.kind,
    httpStatus: result.kind === "ok" || result.kind === "agt_error" ? result.status : null,
    responseBody: result.kind === "ok" || result.kind === "agt_error" ? (result.body ?? null) : null,
    decision,
  };
}

/** Os nossos documentos desse dia com número da AGT deste ambiente. */
async function ourDocuments(db: TenantClient, environment: string, day: string): Promise<OurDocument[]> {
  const rows = await db.document.findMany({
    where: { agtDocumentNo: { not: null }, agtSeries: { environment }, data: { path: ["draft", "issueDate"], equals: day } },
    select: { agtDocumentNo: true, agtState: true },
  });
  return rows.map((r) => ({ documentNo: r.agtDocumentNo!, issueDate: day, agtState: r.agtState }));
}

/** Data de emissão dos números da lista que existem na empresa noutro dia. */
async function datesElsewhere(db: TenantClient, environment: string, numbers: readonly string[]): Promise<Map<string, string>> {
  if (!numbers.length) return new Map();
  const rows = await db.document.findMany({
    where: { agtDocumentNo: { in: [...numbers] }, agtSeries: { environment } },
    select: { agtDocumentNo: true, data: true },
  });
  const out = new Map<string, string>();
  for (const r of rows) {
    const issueDate = (r.data as { draft?: { issueDate?: unknown } } | null)?.draft?.issueDate;
    out.set(r.agtDocumentNo!, typeof issueDate === "string" ? issueDate : "");
  }
  return out;
}

export async function listDayAtAgt(
  db: TenantClient,
  tenantId: string,
  taxRegistrationNumber: string,
  day: string,
  deps: DocumentCheckDeps,
): Promise<DayListResult> {
  const { config } = deps;
  if (config.environment !== "homologation" && config.environment !== "production") throw new Error("listarFacturas só em homologação ou produção.");
  assertServiceAllowed(config, "listarFacturas");
  const environment = config.environment;
  const log = deps.log ?? ((message: string) => console.error(`[agt] ${message}`));
  const now = deps.now ?? (() => new Date());

  let keys;
  try {
    keys = { softwareKey: await deps.softwareKeys.getSoftwareKey(), taxpayerKey: await deps.taxpayerKeys.getTaxpayerKey(tenantId, taxRegistrationNumber) };
  } catch (error) {
    log(`lista de ${day}: não foi possível assinar (${short(error)})`);
    return { kind: "no_key", reason: error instanceof KeyNotConfiguredError ? error.message : null };
  }

  const client = new AgtHttpClient(config, deps.fetch);
  const pages: ReturnType<typeof pageRecord>[] = [];
  const listed: ListedDocument[] = [];
  let agtCount: number | null = null;
  let stop: { reason: string; scope: "all" | "tenant" | "none" } | null = null;

  for (let page = 0; ; page += 1) {
    const requestBody = buildListDocumentsRequest(
      { queryStartDate: day, queryEndDate: day, page, size: LIST_PAGE_SIZE },
      { config, ...keys, taxRegistrationNumber, now },
    );
    const result = await client.post("listarFacturas", requestBody);
    const decision = decideListPage(result);
    pages.push(pageRecord(page, requestBody, result, decision.kind));
    if (decision.kind === "retry") {
      stop = { reason: decision.reason, scope: "all" };
      break;
    }
    if (decision.kind === "config_error") {
      stop = { reason: `erro de configuração (${decision.errors.map((e) => e.code).join(", ") || "sem código"})`, scope: "tenant" };
      break;
    }
    if (decision.kind === "unexpected") {
      stop = { reason: decision.reason, scope: "none" };
      break;
    }
    if (agtCount !== null && decision.count !== agtCount) {
      stop = { reason: "o total da AGT mudou a meio das páginas", scope: "none" };
      break;
    }
    agtCount = decision.count;
    listed.push(...decision.documents);
    const total = pageCount(decision.count);
    if (total > LIST_MAX_PAGES) {
      stop = { reason: `${decision.count} documentos, mais do que ${LIST_MAX_PAGES} páginas numa volta`, scope: "none" };
      break;
    }
    if (page + 1 >= total) break;
  }

  if (!stop && agtCount !== null && listed.length !== agtCount) {
    stop = { reason: `a AGT disse ${agtCount} documentos e as páginas trouxeram ${listed.length}`, scope: "none" };
  }

  let differences: ListDifference[] = [];
  if (!stop) {
    const ours = await ourDocuments(db, environment, day);
    const ourNos = new Set(ours.map((d) => d.documentNo));
    const elsewhere = await datesElsewhere(db, environment, listed.map((d) => d.documentNo).filter((n) => !ourNos.has(n)));
    differences = compareDay(day, listed, ours, elsewhere);
  }

  await db.agtDocumentListCheck.create({
    data: {
      tenantId,
      environment,
      taxRegistrationNumber,
      documentDate: new Date(`${day}T00:00:00.000Z`),
      outcome: stop ? "incomplete" : "complete",
      stopReason: stop?.reason ?? null,
      pages: asJson(pages),
      agtCount: stop ? null : agtCount,
      differences: asJson(differences),
      createdAt: now(),
    },
  });

  if (stop) {
    log(`lista de ${day}: ficou incompleta (${stop.reason})`);
    return { kind: "incomplete", reason: stop.reason, stop: stop.scope };
  }
  if (differences.length) {
    const byKind = new Map<string, number>();
    for (const d of differences) byKind.set(d.kind, (byKind.get(d.kind) ?? 0) + 1);
    log(`lista de ${day}: ${differences.length} diferença(s) com a AGT para rever (${[...byKind].map(([k, n]) => `${k} ${n}`).join(", ")})`);
  }
  return { kind: "complete", agtCount: agtCount ?? 0, differences };
}
