/**
 * Porque é que um dispositivo deixou de receber notificações (D-19, revisão de 16/12/2026). Puro, sem I/O.
 * - expired: o serviço de push disse que a subscrição já não existe (404 ou 410);
 * - failures: falhou muitas vezes seguidas;
 * - user: a pessoa desligou-o;
 * - limit: passou do máximo de dispositivos por pessoa;
 * - replaced: o browser renovou a subscrição e o endereço novo ficou no lugar do antigo;
 * - moved: o mesmo browser passou para outra conta.
 */
export const REMOVAL_REASONS = ["expired", "failures", "user", "limit", "replaced", "moved"] as const;
export type RemovalReason = (typeof REMOVAL_REASONS)[number];

/** Por quanto tempo a página da conta explica uma saída, e o browser pode renovar uma subscrição que saiu. */
export const REMOVAL_NOTICE_MS = 30 * 24 * 60 * 60_000;
/** Dados de saída mais antigos do que isto apagam-se (minimização). */
export const REMOVAL_RETENTION_MS = 90 * 24 * 60 * 60_000;

/** Saídas que a pessoa não pediu e que o browser pode corrigir sozinho ao renovar a subscrição. */
const RENEWABLE: readonly RemovalReason[] = ["expired", "failures"];

/**
 * O browser pode trocar o endereço antigo pelo novo se o antigo for desta pessoa: ainda registado em nome
 * dela, ou saído há menos de 30 dias por ter expirado ou falhado. Nunca se o último registo for outro motivo
 * (desligado pela pessoa, passado para outra conta, acima do máximo).
 */
export function canReplaceSubscription(input: {
  registeredTo: string | null;
  userId: string;
  lastRemoval: { reason: RemovalReason; at: Date } | null;
  now: Date;
}): boolean {
  if (input.registeredTo !== null) return input.registeredTo === input.userId;
  const removal = input.lastRemoval;
  if (!removal) return false;
  return RENEWABLE.includes(removal.reason) && input.now.getTime() - removal.at.getTime() < REMOVAL_NOTICE_MS;
}

/** Texto para a página da conta quando este browser deixou de receber sem a pessoa pedir. */
export function removalNotice(reason: RemovalReason): string {
  switch (reason) {
    case "expired":
      return "O serviço de notificações do browser deixou de aceitar este dispositivo, o que acontece quando o browser renova a ligação ou retira a autorização.";
    case "failures":
      return "As últimas notificações não chegaram a este dispositivo e ele saiu da lista.";
    case "limit":
      return "Activou notificações em mais dispositivos do que o máximo, e este, o mais antigo, saiu da lista.";
    case "moved":
      return "Outra conta entrou neste browser e activou as notificações nele.";
    default:
      return "Este dispositivo saiu da lista.";
  }
}
