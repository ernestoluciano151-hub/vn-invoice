"use server";

/**
 * AGT na área de cliente. Leituras (F9): a «Informação fiscal» de um documento e o estado na AGT de cada documento
 * da lista, com a guarda `invoice:view` (quem vê o documento vê o seu estado fiscal). Consulta (F8): «Consultar na
 * AGT» com `consultarFactura`, só para o proprietário e o administrador e só com a emissão da AGT aberta para a
 * empresa (homologação, empresas do ensaio). Sempre com o cliente Prisma preso à empresa da sessão.
 */
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { loadAgtConfig } from "@/modules/agt/config/environments";
import { agtIssueEnvironment } from "@/modules/agt/emission/issue-mode";
import { DbTaxpayerKeyProvider } from "@/modules/agt/keys/credential-repository";
import { softwareKeyProviderFromEnv } from "@/modules/agt/keys/key-provider";
import { MANUAL_CHECK_INTERVAL_MS } from "@/modules/agt/submission/consult";
import { checkDocumentAtAgt } from "@/modules/agt/submission/document-check";
import { readAgtStates, readFiscalInfo } from "@/modules/agt/submission/fiscal-info-repository";
import type { AgtIssuedState, FiscalInfoView } from "@/modules/agt/submission/fiscal-info";

const READ_FAILED = "Não foi possível ler a informação fiscal. Tente de novo dentro de momentos.";

function logFailure(scope: string, error: unknown) {
  console.error(`[agt] ${scope} falhou`, (error as Error)?.name);
}

/** Nulo quando o documento não tem número da AGT (pró-forma, rascunho, emissão fiscal fechada). */
export async function loadFiscalInfo(documentId: string): Promise<ActionResult<FiscalInfoView | null>> {
  const guard = await tenantAction("invoice", "view");
  if (!guard.ok) return guard;
  if (typeof documentId !== "string" || !documentId || documentId.length > 100) return ok(null);
  try {
    // Corrigir um rejeitado (F7) e consultar na AGT (F8): só o proprietário e o administrador (D1) e só com a
    // emissão da AGT aberta.
    const { can, tenantId } = guard.value;
    const mayAct = can("invoice", "credit_note") && agtIssueEnvironment(process.env, tenantId) !== null;
    return ok(await readFiscalInfo(guard.value.db, documentId, mayAct, mayAct));
  } catch (error) {
    logFailure("informação fiscal", error);
    return failure(READ_FAILED);
  }
}

export async function loadAgtStates(): Promise<ActionResult<Record<string, AgtIssuedState>>> {
  const guard = await tenantAction("invoice", "view");
  if (!guard.ok) return guard;
  try {
    return ok(await readAgtStates(guard.value.db));
  } catch (error) {
    logFailure("estados AGT", error);
    return failure(READ_FAILED);
  }
}

const CONSULT_MESSAGES = {
  closed: "A consulta na AGT não está disponível para esta empresa.",
  notApplicable: "Este documento não tem número da AGT para consultar.",
  tooSoon: "Este documento foi consultado há instantes. Espere um minuto e tente de novo.",
  noKey: "Ainda não é possível consultar: a chave AGT da empresa não está guardada no servidor.",
  failed: "Não foi possível consultar a AGT. Tente de novo dentro de momentos.",
} as const;

/**
 * F8: consulta o documento na AGT (`consultarFactura`) e grava a resposta. Só a validação (V ou P) muda o estado;
 * o E93 e as respostas por perceber ficam para revisão. Devolve a frase a mostrar; a secção volta a ler-se depois.
 */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export async function consultAtAgt(documentId: string): Promise<ActionResult<string>> {
  const guard = await tenantAction("invoice", "view");
  if (!guard.ok) return guard;
  const { can, tenantId, userId, db } = guard.value;
  if (!can("invoice", "credit_note") || agtIssueEnvironment(process.env, tenantId) === null) return failure(CONSULT_MESSAGES.closed);
  if (typeof documentId !== "string" || !documentId || documentId.length > 100) return failure(CONSULT_MESSAGES.notApplicable);
  try {
    const last = await db.agtDocumentCheck.findFirst({ where: { documentId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (last && Date.now() - last.createdAt.getTime() < MANUAL_CHECK_INTERVAL_MS) return failure(CONSULT_MESSAGES.tooSoon);
    const result = await checkDocumentAtAgt(
      db,
      tenantId,
      documentId,
      {
        config: loadAgtConfig(process.env),
        softwareKeys: softwareKeyProviderFromEnv(process.env),
        // A emissão da AGT só abre em homologação (agtIssueEnvironment acima): é esse o ambiente da chave.
        taxpayerKeys: new DbTaxpayerKeyProvider(db, "homologation", () => process.env.AGT_KEY_ENCRYPTION_KEY),
      },
      { origin: "manual", requestedBy: userId },
    );
    if (result.kind === "not_applicable") return failure(CONSULT_MESSAGES.notApplicable);
    if (result.kind === "no_key") return failure(result.reason ? `Ainda não é possível consultar: ${lowerFirst(result.reason)}` : CONSULT_MESSAGES.noKey);
    switch (result.decision.kind) {
      case "validated":
        return ok(result.decision.validationStatus === "P" ? "A AGT tem este documento como válido, com penalização." : "A AGT tem este documento como válido.");
      case "unknown":
        return ok("A AGT respondeu que não conhece este documento. Vamos rever o caso.");
      case "unexpected":
        return ok("A AGT respondeu de forma inesperada. Vamos rever o caso.");
      case "config_error":
        return ok("A AGT recusou a consulta. Os erros ficaram registados para o suporte.");
      case "retry":
        return failure(CONSULT_MESSAGES.failed);
    }
  } catch (error) {
    logFailure("consulta na AGT", error);
    return failure(CONSULT_MESSAGES.failed);
  }
}
