import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import { readConsents } from "./consent-queries";
import { consentEvents, type ConsentChoices, type ConsentSource, type EffectiveConsents } from "./domain/consent";
import type { RecordedConsent } from "./marketing/domain/sync";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * O que vale hoje para a conta: sem registo, nada foi consentido; um «sim» a um texto que já mudou não
 * conta até a pessoa o renovar. Qualquer envio de comunicações (Brevo, Listmonk) tem de passar por aqui.
 */
export async function loadConsents(userId: string, db: Db = prisma): Promise<EffectiveConsents> {
  return readConsents(db, userId);
}

/**
 * Grava as escolhas e a prova (versão do texto, origem, IP em hash) numa só transacção. Devolve os eventos
 * gravados, para quem chama pôr a mudança na fila da Brevo depois da transacção (nunca dentro dela).
 */
export async function recordConsents(userId: string, source: ConsentSource, next: ConsentChoices, ip: string | null): Promise<RecordedConsent[]> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.communicationPreference.findUnique({ where: { userId } });
    // Compara com o que vale hoje: voltar a marcar um «sim» de um texto antigo grava um evento novo.
    const previous = current ? (await loadConsents(userId, tx)).choices : undefined;
    const events = consentEvents(source, next, previous).map((e) => ({ ...e, id: randomUUID() }));
    await tx.communicationPreference.upsert({ where: { userId }, create: { userId, ...next }, update: next });
    if (events.length) await tx.consentEvent.createMany({ data: events.map((e) => ({ ...e, userId, ip })) });
    return events.map(({ id, purpose, value }) => ({ id, purpose, value }));
  });
}
