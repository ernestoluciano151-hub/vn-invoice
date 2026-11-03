import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import {
  CONSENT_PURPOSES,
  consentEvents,
  effectiveConsents,
  type ConsentChoices,
  type ConsentPurpose,
  type ConsentSource,
  type EffectiveConsents,
  type LatestConsent,
} from "./domain/consent";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * O que vale hoje para a conta: sem registo, nada foi consentido; um «sim» a um texto que já mudou não
 * conta até a pessoa o renovar. Qualquer envio de comunicações (Brevo, Listmonk) tem de passar por aqui.
 */
export async function loadConsents(userId: string, db: Db = prisma): Promise<EffectiveConsents> {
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

/** Grava as escolhas e a prova (versão do texto, origem, IP em hash) numa só transacção. */
export async function recordConsents(userId: string, source: ConsentSource, next: ConsentChoices, ip: string | null) {
  await prisma.$transaction(async (tx) => {
    const current = await tx.communicationPreference.findUnique({ where: { userId } });
    // Compara com o que vale hoje: voltar a marcar um «sim» de um texto antigo grava um evento novo.
    const previous = current ? (await loadConsents(userId, tx)).choices : undefined;
    const events = consentEvents(source, next, previous);
    await tx.communicationPreference.upsert({ where: { userId }, create: { userId, ...next }, update: next });
    if (events.length) await tx.consentEvent.createMany({ data: events.map((e) => ({ ...e, userId, ip })) });
  });
}
