"use server";

import { prisma } from "@/lib/server/prisma";
import { companyTaxIdProblem, normalizeCompanyTaxId } from "@/modules/company/domain/tax-id";
import { alertOwnerOfExistingAccount } from "@/modules/identity/auth";
import { getSession } from "@/modules/identity/session";
import { SIGN_UP_CODES, taxIdHasAccount } from "@/modules/identity/sign-up-guard";
import { PerKeyRateLimit } from "@/modules/taxpayer-lookup/domain/access";

// Para ninguém usar este passo para sondar NIFs: poucas verificações por pessoa e por minuto.
const perUser = new PerKeyRateLimit(10);

export type CompanyTaxIdResult = { ok: true } | { ok: false; error: string; code?: string };

/**
 * NIF com que a empresa vai nascer (D-26): o do registo, ou outro se a pessoa o corrigir aqui. Verifica que
 * ainda não tem conta e guarda-o na pessoa; o gancho da criação da empresa volta a verificar.
 */
export async function setCompanyTaxId(raw: string): Promise<CompanyTaxIdResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "A sua sessão terminou. Entre de novo para continuar." };
  if (!perUser.take(session.user.id)) return { ok: false, error: "Fez muitas tentativas seguidas. Espere um pouco e tente outra vez." };
  const problem = companyTaxIdProblem(typeof raw === "string" ? raw : "");
  if (problem) return { ok: false, error: problem };
  const taxId = normalizeCompanyTaxId(raw);
  if (await taxIdHasAccount(prisma, taxId, session.user.id)) {
    alertOwnerOfExistingAccount({ reason: "tax_id", taxId });
    return { ok: false, error: "Já existe uma conta com este NIF.", code: SIGN_UP_CODES.TAX_ID_TAKEN };
  }
  await prisma.user.update({ where: { id: session.user.id }, data: { signupTaxId: taxId } });
  return { ok: true };
}
