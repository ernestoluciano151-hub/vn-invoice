/**
 * Quando se pode enviar uma notificação push (doc. 05 §11). Puro, sem I/O.
 * Horas de Luanda (Africa/Luanda, UTC+1 sem hora de Verão). Decisão interna: ninguém é acordado e o
 * marketing não cansa (no máximo 1 por dia e 3 por semana; ofertas no máximo 1 por semana).
 */
import type { PushCategory } from "./categories.ts";

export type PushGroup = "reminders" | "marketing";

export function groupOf(category: PushCategory): PushGroup {
  return category === "reminders" ? "reminders" : "marketing";
}

/** Janela de envio em horas de Luanda: [início, fim). */
export const SEND_WINDOW: Record<PushGroup, readonly [number, number]> = {
  reminders: [8, 21],
  marketing: [10, 19],
};

export const DAY_MS = 24 * 60 * 60_000;
export const MARKETING_PER_WEEK = 3;
export const OFFERS_PER_WEEK = 1;
/** Um rascunho parado há mais de 24 horas merece lembrete; um com mais de 30 dias já não. */
export const DRAFT_IDLE_MS = DAY_MS;
export const DRAFT_MAX_AGE_MS = 30 * DAY_MS;
/** Por quanto tempo o serviço de push guarda a mensagem se o dispositivo estiver desligado. */
export const PUSH_TTL_SECONDS: Record<PushGroup, number> = { reminders: 12 * 60 * 60, marketing: 6 * 60 * 60 };

const LUANDA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Luanda",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function luandaParts(at: Date) {
  const parts = Object.fromEntries(LUANDA.formatToParts(at).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** A data em Luanda (AAAA-MM-DD). */
export function luandaDate(at: Date): string {
  return luandaParts(at).date;
}

export function withinSendWindow(group: PushGroup, at: Date): boolean {
  const { hour } = luandaParts(at);
  const [start, end] = SEND_WINDOW[group];
  return hour >= start && hour < end;
}

/** Vaga diária de um grupo: a base de dados recusa uma segunda com a mesma vaga (um envio por dia). */
export function dailySlot(group: PushGroup, at: Date): string {
  return `${group}:${luandaDate(at)}`;
}

export type SentRecord = { category: PushCategory; at: Date };

/** Pode sair hoje mais uma mensagem de marketing desta categoria? (O limite diário fica na vaga.) */
export function marketingAllowed(category: "tips" | "offers", history: readonly SentRecord[], now: Date): boolean {
  const weekAgo = now.getTime() - 7 * DAY_MS;
  const lastWeek = history.filter((h) => h.category !== "reminders" && h.at.getTime() > weekAgo);
  if (lastWeek.length >= MARKETING_PER_WEEK) return false;
  if (category === "offers" && lastWeek.filter((h) => h.category === "offers").length >= OFFERS_PER_WEEK) return false;
  return true;
}

/**
 * Qual a categoria de marketing a seguir: das ligadas e permitidas, a que saiu há mais tempo (as ofertas
 * perdem os empates, para as dicas virem primeiro).
 */
export function nextMarketingCategory(
  enabled: { tips: boolean; offers: boolean },
  history: readonly SentRecord[],
  now: Date,
): "tips" | "offers" | null {
  const candidates = (["tips", "offers"] as const).filter((c) => enabled[c] && marketingAllowed(c, history, now));
  if (candidates.length === 0) return null;
  const lastAt = (c: "tips" | "offers") => Math.max(0, ...history.filter((h) => h.category === c).map((h) => h.at.getTime()));
  return [...candidates].sort((a, b) => lastAt(a) - lastAt(b))[0];
}

export type DraftRef = { tenantId: string; id: string; updatedAt: Date };

/** Rascunhos que merecem lembrete: parados há mais de 24 horas, com menos de 30 dias, ainda não lembrados nesta versão. */
export function draftsToRemind(drafts: readonly DraftRef[], reminded: ReadonlySet<string>, now: Date): DraftRef[] {
  const t = now.getTime();
  return drafts.filter((d) => {
    const idle = t - d.updatedAt.getTime();
    return idle >= DRAFT_IDLE_MS && idle <= DRAFT_MAX_AGE_MS && !reminded.has(draftReminderKey(d));
  });
}

/** Um lembrete por versão do rascunho: se for mexido e voltar a ficar parado, merece outro. */
export function draftReminderKey(d: DraftRef): string {
  return `${d.tenantId}:${d.id}:${d.updatedAt.toISOString()}`;
}
