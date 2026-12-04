/**
 * Leitura do consentimento em vigor e saída comercial vinda de uma ferramenta, com o cliente da base recebido
 * por parâmetro (a fila da Brevo e os testes de integração usam-nas com a base de testes). consent-store.ts usa
 * estas funções com o cliente do servidor.
 */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.ts";
import {
  CONSENT_PURPOSES,
  CONSENT_TEXT_VERSION,
  effectiveConsents,
  type ConsentPurpose,
  type ConsentSource,
  type EffectiveConsents,
  type LatestConsent,
} from "./domain/consent.ts";

type Db = Prisma.TransactionClient | PrismaClient;

/** O que vale hoje para a conta: sem registo, nada foi consentido; um «sim» a um texto antigo não conta. */
export async function readConsents(db: Db, userId: string): Promise<EffectiveConsents> {
  const row = await db.communicationPreference.findUnique({ where: { userId } });
  const stored = { commercial: row?.commercial ?? false, newsletter: row?.newsletter ?? false };
  const latest: Partial<Record<ConsentPurpose, LatestConsent>> = {};
  for (const purpose of CONSENT_PURPOSES) {
    const event = await db.consentEvent.findFirst({
      where: { userId, purpose },
      orderBy: { occurredAt: "desc" },
      select: { value: true, textVersion: true },
    });
    if (event) latest[purpose] = event;
  }
  return effectiveConsents(stored, latest);
}

/**
 * Grava o «não» comercial pedido fora da app (saída pelo link ou queixa na Brevo). Idempotente: se já não havia
 * «sim» guardado nem em vigor, não grava nada e devolve `null`; senão devolve o id do evento de prova. A
 * newsletter não muda (é outra finalidade e outra ferramenta). Sem IP: o pedido vem da Brevo, não da pessoa.
 */
export async function recordCommercialOptOut(db: PrismaClient, userId: string, source: Extract<ConsentSource, "brevo_webhook">): Promise<string | null> {
  return db.$transaction(async (tx) => {
    // Bloqueia a linha das preferências: dois avisos iguais ao mesmo tempo gravam uma só prova.
    await tx.$queryRaw`SELECT 1 FROM "communication_preferences" WHERE "user_id" = ${userId} FOR UPDATE`;
    const row = await tx.communicationPreference.findUnique({ where: { userId } });
    const current = await readConsents(tx, userId);
    if (!row?.commercial && !current.choices.commercial) return null;
    const id = randomUUID();
    await tx.communicationPreference.update({ where: { userId }, data: { commercial: false } });
    await tx.consentEvent.create({ data: { id, userId, purpose: "commercial", value: false, source, textVersion: CONSENT_TEXT_VERSION, ip: null } });
    return id;
  });
}
