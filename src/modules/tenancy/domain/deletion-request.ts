/**
 * Pedido de eliminação da conta da empresa (decisões de 04/11/2026, §3; feito em «A minha conta»). Puro, sem I/O.
 * O motivo é opcional: a pessoa pode escolher um da lista, escrever mais, as duas coisas ou nenhuma. Pedir não
 * apaga nada; os documentos fiscais e os registos de conservação obrigatória ficam (prazos: jurista, J-04).
 */
export const DELETION_REASON_MAX = 1000;
export const DELETION_COMMENT_MAX = 800;

export const DELETION_REASONS = {
  no_longer_needed: "Já não preciso de facturar",
  price: "O preço não me serve",
  missing_features: "Faltam funcionalidades de que preciso",
  other_software: "Mudei para outro programa",
  hard_to_use: "É difícil de usar",
  other: "Outro motivo",
} as const;
export type DeletionReasonCode = keyof typeof DELETION_REASONS;

export type DeletionReason = { ok: true; reason: string | null } | { ok: false; error: string };

/** Motivo como fica guardado: «Escolha. Comentário», só a escolha, só o comentário, ou nulo. */
export function parseDeletionReason(input: { choice?: unknown; comment?: unknown } | null | undefined): DeletionReason {
  const choice = input?.choice ?? null;
  const comment = input?.comment ?? "";
  if (choice !== null && choice !== "" && !(typeof choice === "string" && Object.hasOwn(DELETION_REASONS, choice))) {
    return { ok: false, error: "Escolha um dos motivos da lista." };
  }
  if (typeof comment !== "string") return { ok: false, error: "O comentário não é válido." };
  const text = comment.trim();
  if (text.length > DELETION_COMMENT_MAX) return { ok: false, error: `O comentário pode ter até ${DELETION_COMMENT_MAX} caracteres.` };
  const label = choice ? DELETION_REASONS[choice as DeletionReasonCode] : null;
  const reason = [label, text].filter(Boolean).join(". ");
  return { ok: true, reason: reason || null };
}
