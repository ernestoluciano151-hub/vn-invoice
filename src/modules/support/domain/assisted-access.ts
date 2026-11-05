/**
 * Acesso assistido (D-07, doc. 03 §5). Puro, sem I/O.
 *
 * A empresa autoriza nas Configurações; a equipa do VN INVOICE vê os documentos só em leitura durante 1 hora;
 * cada visualização fica registada e a empresa vê o registo. Não existe «entrar como cliente».
 */
export const ASSISTED_ACCESS_MINUTES = 60;

export type GrantWindow = { expiresAt: Date; revokedAt: Date | null };

export function isGrantActive(grant: GrantWindow | null | undefined, now: Date): boolean {
  return Boolean(grant && !grant.revokedAt && grant.expiresAt.getTime() > now.getTime());
}

export function grantExpiry(now: Date): Date {
  return new Date(now.getTime() + ASSISTED_ACCESS_MINUTES * 60_000);
}

/** Acções da auditoria do backoffice que a empresa vê na sua página. */
export const ASSISTED_VIEW_ACTIONS = ["company.assisted_documents_viewed", "company.assisted_document_viewed"] as const;

export const ASSISTED_MESSAGES = {
  alreadyActive: "O acesso do suporte já está autorizado. Pode terminá-lo quando quiser.",
  notActive: "Não há nenhum acesso do suporte autorizado neste momento.",
} as const;
