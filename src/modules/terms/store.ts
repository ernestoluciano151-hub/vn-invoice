/**
 * Aceitações dos Termos e Condições na base de dados (D-23). Só servidor; a pessoa vem sempre da sessão ou
 * do registo que o Better Auth acabou de criar, nunca do pedido.
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { TERMS_VERSION } from "./domain/terms.ts";

type Db = Pick<PrismaClient, "termsAcceptance">;

export type TermsSource = "sign_up" | "renewal";

/** A pessoa já aceitou a versão em vigor? */
export async function hasAcceptedTerms(db: Db, userId: string, version = TERMS_VERSION): Promise<boolean> {
  return (await db.termsAcceptance.count({ where: { userId, termsVersion: version } })) > 0;
}

/** Grava a aceitação da versão em vigor; repetir não faz nada (uma por pessoa e versão). */
export async function recordTermsAcceptance(db: Db, userId: string, source: TermsSource, ip: string | null): Promise<void> {
  await db.termsAcceptance.createMany({ data: [{ userId, termsVersion: TERMS_VERSION, source, ip }], skipDuplicates: true });
}
