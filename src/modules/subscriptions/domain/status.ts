/**
 * Estados da subscrição e o que cada um permite (docs/consolidacao/04 §5 e §6). Puro, sem I/O.
 * O estado efectivo calcula-se das datas: o servidor nunca deixa emitir depois do fim, mesmo que a tarefa
 * agendada ainda não tenha gravado a transição.
 */
import { GRACE_DAYS } from "../config/policy.ts";

export const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "expired", "suspended", "cancelled"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type SubscriptionDates = {
  status: SubscriptionStatus;
  trialEndsAt: Date;
  /** Fim do período pago do contrato em vigor; nulo durante o trial. */
  periodEndsAt: Date | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return typeof value === "string" && (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

/**
 * Transições permitidas. A activação (`→ active`) só acontece com um contrato criado pela confirmação do
 * pagamento (Fase 5); a suspensão é da equipa da plataforma (Fase 6).
 */
const TRANSITIONS: Record<SubscriptionStatus, readonly SubscriptionStatus[]> = {
  trialing: ["active", "expired", "suspended"],
  active: ["active", "past_due", "cancelled", "suspended"],
  past_due: ["active", "expired", "suspended"],
  cancelled: ["active", "expired", "suspended"],
  expired: ["active", "suspended"],
  suspended: ["trialing", "active", "past_due", "cancelled", "expired"],
};

export function canTransition(from: SubscriptionStatus, to: SubscriptionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Fim da tolerância depois do período pago. */
export function graceEndsAt(periodEndsAt: Date): Date {
  return new Date(periodEndsAt.getTime() + GRACE_DAYS * DAY_MS);
}

/** Estado tal como deve valer neste instante, a partir do gravado e das datas. */
export function effectiveStatus(sub: SubscriptionDates, now: Date): SubscriptionStatus {
  switch (sub.status) {
    case "trialing":
      return now < sub.trialEndsAt ? "trialing" : "expired";
    case "active":
    case "past_due":
      if (!sub.periodEndsAt) return "expired";
      if (now < sub.periodEndsAt) return "active";
      return now < graceEndsAt(sub.periodEndsAt) ? "past_due" : "expired";
    case "cancelled":
      // Cancelar não corta o acesso: vale até ao fim do período pago, sem tolerância.
      return sub.periodEndsAt && now < sub.periodEndsAt ? "cancelled" : "expired";
    default:
      return sub.status;
  }
}

export type Access = {
  /**
   * Todos os serviços da empresa no sistema: documentos, clientes, artigos, pagamentos, envios, consultar,
   * descarregar, exportar, configurações e utilizadores (D-20, alargado a 03/11/2026). Só a subscrição
   * fica de fora, para se poder regularizar.
   */
  operate: boolean;
};

/**
 * Expirada ou suspensa, a empresa fica pausada até regularizar: tudo pára menos a subscrição (D-20). A conta
 * pessoal de cada pessoa (senha, dois passos, consentimentos, sair) não é da empresa e continua.
 */
export function accessFor(status: SubscriptionStatus): Access {
  return { operate: status === "trialing" || status === "active" || status === "past_due" || status === "cancelled" };
}

/** Dias que faltam até `end`, arredondados para cima (0 quando já passou). */
export function daysLeft(end: Date, now: Date): number {
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
}

/** Fim do trial a partir do início (nunca reinicia: o início é gravado uma vez). */
export function trialEnd(startedAt: Date, days: number): Date {
  return new Date(startedAt.getTime() + days * DAY_MS);
}
