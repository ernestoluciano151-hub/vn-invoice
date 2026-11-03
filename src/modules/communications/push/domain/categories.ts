/**
 * Categorias das notificações push (doc. 05 §11). Puro, sem I/O.
 * Cada categoria tem a sua caixa, nunca juntas, e cada escolha fica provada com a versão do texto (como os
 * consentimentos de email). O responsável transmitiu a 03/11/2026 que o jurista aceita as notificações de
 * marketing por push (J-11, resposta verbal; falta a confirmação escrita).
 */
export const PUSH_CATEGORIES = ["reminders", "tips", "offers"] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];
export type PushChoices = Record<PushCategory, boolean>;

/** Muda sempre que um texto abaixo mudar. */
export const PUSH_TEXT_VERSION = "2026-11-03-push-rev1";

/** Finalidade guardada em consent_events, separada das finalidades de email. */
export const PUSH_CONSENT_PURPOSE: Record<PushCategory, string> = {
  reminders: "push_reminders",
  tips: "push_tips",
  offers: "push_offers",
};

export const PUSH_CATEGORY_TEXTS: Record<PushCategory, string> = {
  reminders: "Lembretes da minha conta, como facturas que ficaram por terminar.",
  tips: "Dicas para usar melhor o VN INVOICE e, de vez em quando, uma piadinha.",
  offers: "Ofertas, promoções e informação sobre planos.",
};

export const PUSH_NOTICE =
  "As notificações chegam a este dispositivo mesmo com a app fechada. Escolha o que quer receber; pode mudar ou desligar quando quiser. Nunca levam valores, nomes de clientes nem números de documentos.";

/** Antes de a pessoa escolher, só os lembretes vêm marcados: são avisos sobre a própria conta. */
export const DEFAULT_PUSH_CHOICES: PushChoices = { reminders: true, tips: false, offers: false };

export const NO_PUSH: PushChoices = { reminders: false, tips: false, offers: false };

/** Só um `true` explícito conta; tudo o resto é «não». */
export function parsePushChoices(value: unknown): PushChoices {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { reminders: v.reminders === true, tips: v.tips === true, offers: v.offers === true };
}

/** As categorias que mudaram (as que ficam provadas com um evento novo). */
export function changedCategories(next: PushChoices, previous: PushChoices | undefined): PushCategory[] {
  return PUSH_CATEGORIES.filter((c) => !previous || previous[c] !== next[c]);
}
