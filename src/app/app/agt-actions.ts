"use server";

/**
 * Leituras da AGT para a área de cliente (F9): a «Informação fiscal» de um documento e o estado na AGT de cada
 * documento da lista. Guarda `invoice:view` (quem vê o documento vê o seu estado fiscal) e cliente Prisma preso
 * à empresa da sessão. Só leitura; nada sai para a AGT.
 */
import { failure, ok, tenantAction, type ActionResult } from "@/lib/server/tenant-action";
import { agtIssueEnvironment } from "@/modules/agt/emission/issue-mode";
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
    // Corrigir um rejeitado (F7): só o proprietário e o administrador (D1) e só com a emissão da AGT aberta.
    const { can, tenantId } = guard.value;
    const mayCorrect = can("invoice", "credit_note") && agtIssueEnvironment(process.env, tenantId) !== null;
    return ok(await readFiscalInfo(guard.value.db, documentId, mayCorrect));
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
