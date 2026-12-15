/** Textos da interface do backoffice para estados e durações. Puro. */
export const STATUS_LABELS: Record<string, string> = {
  trialing: "Em experiência",
  active: "Activa",
  past_due: "Em atraso",
  expired: "Expirada",
  suspended: "Suspensa",
  cancelled: "Cancelada",
  no_subscription: "Sem subscrição",
  all: "Todas",
};

export const STATUS_TONES: Record<string, "success" | "warning" | "danger" | "neutral" | "info"> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  expired: "neutral",
  suspended: "danger",
  cancelled: "neutral",
};

export const DURATION_LABELS: Record<string, string> = {
  MONTHLY: "1 mês",
  QUARTERLY: "3 meses",
  SEMIANNUAL: "6 meses",
  ANNUAL: "12 meses",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: "Por pagar",
  paid: "Paga",
  failed: "Falhou",
  expired: "Expirada",
  discrepancy: "Para rever",
};

export const MEMBER_ROLE_LABELS: Record<string, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  operator: "Operador",
  accountant: "Contabilista",
};

/** Estados de uma volta da conciliação diária. */
export const RUN_STATUS: Record<"running" | "done" | "failed" | "interrupted", { label: string; tone: "success" | "warning" | "danger" | "info" | "neutral" }> = {
  running: { label: "A correr", tone: "info" },
  done: { label: "Terminada", tone: "success" },
  failed: { label: "Parou com erro", tone: "danger" },
  interrupted: { label: "Interrompida", tone: "warning" },
};

/**
 * Nome legível das acções da auditoria do backoffice. Só as que têm nome aqui aparecem por extenso; as outras
 * continuam a mostrar o código técnico, que fica sempre visível por baixo para quem procura no registo.
 */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "agt.taxpayer_key_stored": "Chave AGT guardada",
  "agt.taxpayer_key_replaced": "Chave AGT substituída",
  "agt.taxpayer_key_revoked": "Chave AGT retirada",
  "agt.submission_released": "Pedido AGT enviado outra vez",
};

export const auditActionLabel = (action: string): string | null => AUDIT_ACTION_LABELS[action] ?? null;
