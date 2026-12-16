/**
 * Papéis e permissões da equipa da plataforma (doc. 03 §2, D-33). Puro, sem I/O. Separado da matriz das
 * empresas (src/modules/authorization): uma não serve para a outra.
 *
 * Nenhum papel tem permissão para confirmar um pagamento (D-06): essa permissão nem existe. A reconsulta
 * só pergunta à EasyPay; se a API confirmar, a activação segue o caminho automático.
 */
export const PLATFORM_ROLES = ["PLATFORM_ADMIN", "OPERATOR", "SUPPORT", "FINANCE", "TECHNICAL"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_PERMISSIONS = [
  "company.read",
  "company.suspend",
  "company.revoke_sessions",
  "company.notes",
  "company.assisted_read",
  "subscription.read",
  "payment.read",
  "payment.recheck",
  "payment.export",
  "plan.read",
  "plan.publish",
  "promo.manage",
  "settings.read",
  "deletion.read",
  "deletion.notes",
  "support.read",
  "monitoring.read",
  "audit.read",
  "team.manage",
  /** Chave AGT das empresas do ensaio (F6): carregar, substituir e retirar. Só o administrador. */
  "agt.keys.manage",
  /** Revisão AGT (F8): o que a tarefa deixou por resolver, com números de documentos e erros oficiais. Só o administrador. */
  "agt.review.read",
  /** «Voltar a enviar» um pedido abandonado antes de chegar à AGT (15/12/2026), com motivo. Só o administrador. */
  "agt.submission.release",
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

const MATRIX: Record<PlatformRole, readonly PlatformPermission[]> = {
  PLATFORM_ADMIN: PLATFORM_PERMISSIONS,
  OPERATOR: [
    "company.read",
    "company.suspend",
    "company.revoke_sessions",
    "company.notes",
    "subscription.read",
    "plan.read",
    "settings.read",
    "deletion.read",
    "deletion.notes",
    "support.read",
  ],
  SUPPORT: ["company.read", "company.notes", "company.assisted_read", "subscription.read", "deletion.read", "support.read"],
  FINANCE: ["company.read", "subscription.read", "payment.read", "payment.recheck", "payment.export", "plan.read", "settings.read"],
  TECHNICAL: ["monitoring.read"],
};

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  PLATFORM_ADMIN: "Administrador",
  OPERATOR: "Operações",
  SUPPORT: "Suporte",
  FINANCE: "Financeiro",
  TECHNICAL: "Técnico",
};

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && (PLATFORM_ROLES as readonly string[]).includes(value);
}

export function platformCan(role: PlatformRole, permission: PlatformPermission): boolean {
  return MATRIX[role].includes(permission);
}

export function permissionsOf(role: PlatformRole): readonly PlatformPermission[] {
  return MATRIX[role];
}

export const PLATFORM_NOT_ALLOWED = "O seu papel na equipa não permite fazer isto.";
