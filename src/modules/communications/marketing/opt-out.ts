/**
 * Saída comercial pedida na Brevo (link de saída ou queixa de spam): grava o «não» na app e põe a saída na fila,
 * para o contacto sair também da Brevo (docs/brevo.md §2, regra 4). Idempotente: o mesmo aviso duas vezes grava
 * uma só prova.
 */
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { recordCommercialOptOut } from "../consent-queries.ts";
import { syncKeys } from "./domain/sync.ts";
import type { MarketingSync } from "./sync-store.ts";
import type { OptOutResult } from "./webhook-handler.ts";

export function createBrevoOptOut(db: PrismaClient, sync: Pick<MarketingSync, "enqueue">, now: () => Date = () => new Date()) {
  // A saída e a queixa valem o mesmo «não»; o motivo não se guarda com a prova (a tabela não tem esse campo).
  return async function optOut(email: string): Promise<OptOutResult> {
    const user = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (!user) return "unknown_contact";
    const eventId = await recordCommercialOptOut(db, user.id, "brevo_webhook");
    // Já estava «não» na app: mesmo assim confere-se que o contacto saiu da Brevo (uma linha por pessoa e por dia).
    const key = eventId ? syncKeys.consent(eventId) : `brevo_opt_out:${user.id}:${now().toISOString().slice(0, 10)}`;
    await sync.enqueue([{ kind: "consent_withdrawn", userId: user.id, key }]);
    return eventId ? "recorded" : "already_out";
  };
}
