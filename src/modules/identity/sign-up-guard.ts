/**
 * Registo e criação da empresa (D-26): NIF obrigatório e nada em duplicado. Só servidor.
 *
 * - Quem entra por convite não indica NIF: junta-se a uma empresa que já existe. O convite tem de estar
 *   pendente, dentro do prazo e ser para o mesmo email.
 * - Um NIF «tem conta» quando já há uma empresa com ele, ou uma pessoa com o email confirmado que o
 *   indicou e ainda vai criar a empresa. Registos por confirmar não contam, para ninguém prender o NIF de
 *   outra empresa com um email que não é seu. A palavra final é a unicidade de `company_profile.tax_id`.
 * - O email repetido é anunciado (decisão do responsável), com o caminho para entrar na conta que existe.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { companyTaxIdProblem, normalizeCompanyTaxId } from "@/modules/company/domain/tax-id";

export const SIGN_UP_CODES = {
  EMAIL_TAKEN: "EMAIL_TAKEN",
  TAX_ID_TAKEN: "TAX_ID_TAKEN",
  TAX_ID_REQUIRED: "TAX_ID_REQUIRED",
  TAX_ID_INVALID: "TAX_ID_INVALID",
} as const;
export type SignUpCode = (typeof SIGN_UP_CODES)[keyof typeof SIGN_UP_CODES];

export type SignUpCheck = { ok: true; taxId: string | null } | { ok: false; code: SignUpCode; message: string };

/** Convite pendente e dentro do prazo para este email: dispensa o NIF. */
export async function invitationFor(db: PrismaClient, invitationId: unknown, email: string, now = new Date()): Promise<boolean> {
  if (typeof invitationId !== "string" || !invitationId || invitationId.length > 100) return false;
  const invitation = await db.invitation.findUnique({ where: { id: invitationId }, select: { email: true, status: true, expiresAt: true } });
  return Boolean(invitation && invitation.status === "pending" && invitation.expiresAt > now && invitation.email.toLowerCase() === email.toLowerCase());
}

/** O NIF já pertence a uma conta (empresa criada, ou pessoa confirmada que a vai criar)? */
export async function taxIdHasAccount(db: PrismaClient, taxId: string, exceptUserId?: string): Promise<boolean> {
  const nif = normalizeCompanyTaxId(taxId);
  const company = await db.companyProfile.findUnique({ where: { taxId: nif }, select: { tenantId: true } });
  if (company) return true;
  const person = await db.user.findFirst({
    where: { signupTaxId: nif, emailVerified: true, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
    select: { id: true },
  });
  return Boolean(person);
}

export function taxIdFailure(raw: string): SignUpCheck | null {
  const problem = companyTaxIdProblem(raw);
  if (!problem) return null;
  return { ok: false, code: raw.trim() ? SIGN_UP_CODES.TAX_ID_INVALID : SIGN_UP_CODES.TAX_ID_REQUIRED, message: problem };
}

/** Verificações do registo, por ordem: NIF (se não vier por convite), email e NIF repetidos. */
export async function checkSignUp(db: PrismaClient, body: { email?: unknown; taxId?: unknown; invitationId?: unknown }): Promise<SignUpCheck> {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const invited = email ? await invitationFor(db, body.invitationId, email) : false;
  const raw = typeof body.taxId === "string" ? body.taxId : "";
  if (!invited) {
    const invalid = taxIdFailure(raw);
    if (invalid) return invalid;
  }
  if (email && (await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } }))) {
    return { ok: false, code: SIGN_UP_CODES.EMAIL_TAKEN, message: "Já existe uma conta com este email." };
  }
  if (invited) return { ok: true, taxId: null };
  const taxId = normalizeCompanyTaxId(raw);
  if (await taxIdHasAccount(db, taxId)) {
    return { ok: false, code: SIGN_UP_CODES.TAX_ID_TAKEN, message: "Já existe uma conta com este NIF." };
  }
  return { ok: true, taxId };
}
