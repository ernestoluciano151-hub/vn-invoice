"use server";

import { headers } from "next/headers";
import { getIP } from "better-auth/api";
import { prisma } from "@/lib/server/prisma";
import { failure, NO_SESSION, ok, type ActionResult } from "@/lib/server/tenant-action";
import { hashIp } from "@/modules/audit/domain/audit-entry";
import { auditHashKey } from "@/modules/audit/recorder";
import { auth } from "@/modules/identity/auth";
import { getSession } from "@/modules/identity/session";
import { TERMS_VERSION } from "@/modules/terms/domain/terms";
import { recordTermsAcceptance } from "@/modules/terms/store";

/**
 * Aceitação de uma versão nova dos Termos e Condições (D-23) por quem já tem conta. A pessoa vem da sessão;
 * a versão aceite é a que o ecrã mostrou, e só vale se for a que está em vigor.
 */
export async function acceptCurrentTerms(version: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return failure(NO_SESSION);
  if (version !== TERMS_VERSION) return failure("Os Termos e Condições mudaram entretanto. Recarregue a página e leia a versão nova.");
  const ip = hashIp(getIP(await headers(), auth.options), auditHashKey());
  await recordTermsAcceptance(prisma, session.user.id, "renewal", ip);
  return ok(undefined);
}
