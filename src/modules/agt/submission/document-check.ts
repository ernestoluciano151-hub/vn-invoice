/**
 * Consulta de um documento à AGT com `consultarFactura` (F8, infraestrutura). Usada pela reconciliação da tarefa
 * (automática) e pelo botão «Consultar na AGT» (manual, só proprietário e administrador, só em homologação).
 *
 * Cada consulta que chega a sair fica em `agt_document_check` (só de acrescentar), com a decisão de `consult.ts`.
 * Só a decisão «validated» muda o estado, e só a partir de «issued_pending_submission», «submitted» ou
 * «pending_validation» (passos permitidos pelo trigger `document_guard`). O E93 e as respostas que não se percebem
 * ficam como estão e vão a revisão (decisão do responsável, 10/12/2026).
 *
 * Recebe sempre o cliente preso à empresa (`scopedToTenant`): um documento de outra empresa não existe aqui.
 * Nunca regista corpos, assinaturas, chaves nem credenciais no registo do servidor.
 */
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { assertServiceAllowed, type AgtConfig } from "../config/environments.ts";
import { AgtHttpClient, type FetchLike } from "../http/client.ts";
import { KeyNotConfiguredError, type SoftwareKeyProvider, type TaxpayerKeyProvider } from "../keys/key-provider.ts";
import { decideAfterConsult, promotionSteps, type ConsultDecision } from "./consult.ts";
import { buildConsultDocumentRequest } from "./request-builder.ts";
import type { AgtDocumentState } from "./state-machine.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;

export type DocumentCheckDeps = {
  config: AgtConfig;
  softwareKeys: SoftwareKeyProvider;
  taxpayerKeys: TaxpayerKeyProvider;
  fetch?: FetchLike;
  now?: () => Date;
  log?: (message: string) => void;
};

export type CheckOrigin = { origin: "automatic" } | { origin: "manual"; requestedBy: string };

export type DocumentCheckResult =
  /** O documento não tem número da AGT deste ambiente: nada sai. */
  | { kind: "not_applicable" }
  /** Sem chave para assinar (nenhuma guardada, de outro NIF ou que não abriu): nada sai. `reason` diz qual, para mostrar. */
  | { kind: "no_key"; reason: string | null }
  /** A consulta saiu e ficou gravada. `state` é o estado do documento depois dela. */
  | { kind: "checked"; decision: ConsultDecision; state: AgtDocumentState | null };

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function short(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "erro desconhecido";
}

/** O que a revisão precisa de saber, sem dados do cliente nem corpos. */
function alertFor(documentNo: string, decision: ConsultDecision): string | null {
  switch (decision.kind) {
    case "unknown":
      return `consulta do documento ${documentNo}: a AGT não o conhece (E93); fica como está e vai a revisão`;
    case "unexpected":
      return `consulta do documento ${documentNo}: ${decision.reason}; fica como está e vai a revisão`;
    case "config_error":
      return `consulta do documento ${documentNo}: erro de configuração (${decision.errors.map((e) => e.code).join(", ") || "sem código"})`;
    default:
      return null;
  }
}

export async function checkDocumentAtAgt(
  db: TenantClient,
  tenantId: string,
  documentId: string,
  deps: DocumentCheckDeps,
  origin: CheckOrigin,
): Promise<DocumentCheckResult> {
  const { config } = deps;
  if (config.environment !== "homologation" && config.environment !== "production") return { kind: "not_applicable" };
  assertServiceAllowed(config, "consultarFactura");
  const environment = config.environment;
  const log = deps.log ?? ((message: string) => console.error(`[agt] ${message}`));

  const doc = await db.document.findFirst({
    where: { id: documentId },
    select: { agtState: true, agtDocumentNo: true, agtSeries: { select: { environment: true, taxRegistrationNumber: true } } },
  });
  if (!doc?.agtDocumentNo || !doc.agtState || doc.agtSeries?.environment !== environment) return { kind: "not_applicable" };
  const documentNo = doc.agtDocumentNo;
  const nif = doc.agtSeries.taxRegistrationNumber;

  let requestBody: Record<string, unknown>;
  try {
    requestBody = buildConsultDocumentRequest(documentNo, {
      config,
      softwareKey: await deps.softwareKeys.getSoftwareKey(),
      taxpayerKey: await deps.taxpayerKeys.getTaxpayerKey(tenantId, nif),
      taxRegistrationNumber: nif,
      ...(deps.now ? { now: deps.now } : {}),
    });
  } catch (error) {
    log(`consulta do documento ${documentNo}: não foi possível assinar (${short(error)})`);
    return { kind: "no_key", reason: error instanceof KeyNotConfiguredError ? error.message : null };
  }

  const result = await new AgtHttpClient(config, deps.fetch).post("consultarFactura", requestBody);
  const decision = decideAfterConsult(result, documentNo);

  const state = await db.$transaction(async (tx) => {
    await tx.agtDocumentCheck.create({
      data: {
        tenantId,
        documentId,
        documentNo,
        environment,
        origin: origin.origin,
        requestedBy: origin.origin === "manual" ? origin.requestedBy : null,
        requestBody: asJson(requestBody),
        outcome: result.kind,
        httpStatus: result.kind === "ok" || result.kind === "agt_error" ? result.status : null,
        responseBody: result.kind === "ok" || result.kind === "agt_error" ? asJson(result.body ?? null) : undefined,
        decision: decision.kind,
        validationStatus: decision.kind === "validated" ? decision.validationStatus : null,
        // O mesmo relógio que decide o intervalo entre consultas (`reconcile`).
        createdAt: (deps.now ?? (() => new Date()))(),
      },
    });
    // O estado pode ter mudado enquanto a consulta estava fora (a tarefa de submissão corre ao mesmo tempo): lê-se
    // outra vez e cada passo só se aplica se o documento ainda estiver no estado de onde parte.
    const current = await tx.document.findFirst({ where: { id: documentId }, select: { agtState: true } });
    let now = (current?.agtState ?? null) as AgtDocumentState | null;
    if (decision.kind !== "validated") return now;
    const steps = promotionSteps(now);
    if (!steps) return now;
    for (const next of steps) {
      const moved = await tx.document.updateMany({ where: { id: documentId, agtState: now! }, data: { agtState: next } });
      if (moved.count !== 1) break;
      now = next;
    }
    return now;
  });

  const alert = alertFor(documentNo, decision);
  if (alert) log(alert);
  return { kind: "checked", decision, state };
}
