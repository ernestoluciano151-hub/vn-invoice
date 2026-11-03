/**
 * Mensagens em português para os erros do Better Auth e regras simples dos formulários de conta.
 * Nunca revelam se um email existe (excepto no registo, onde o Better Auth já o indica).
 */
const BY_CODE: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "O email ou a senha não estão certos.",
  EMAIL_NOT_VERIFIED: "Ainda não confirmou o seu email. Enviámos um novo link para a sua caixa de correio.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este email. Experimente entrar ou recuperar a senha.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este email. Experimente entrar ou recuperar a senha.",
  PASSWORD_TOO_SHORT: "A senha é curta demais. Use pelo menos 10 caracteres.",
  PASSWORD_TOO_LONG: "A senha é longa demais.",
  INVALID_EMAIL: "Este email não parece válido.",
  INVALID_TOKEN: "Este link já não é válido. Peça um novo.",
  TOO_MANY_REQUESTS: "Fez muitas tentativas seguidas. Espere um pouco e tente outra vez.",
  ORGANIZATION_ALREADY_EXISTS: "Já existe uma empresa com este endereço. Escolha outro nome.",
  ORGANIZATION_SLUG_ALREADY_TAKEN: "Já existe uma empresa com este endereço. Escolha outro nome.",
  INVALID_PASSWORD: "A senha não está certa.",
  // Turnstile
  VERIFICATION_FAILED: "Não conseguimos confirmar que é uma pessoa. Tente outra vez.",
  MISSING_RESPONSE: "Espere pela verificação de segurança e tente outra vez.",
  // Verificação em dois passos
  INVALID_CODE: "O código não está certo. Confirme na aplicação autenticadora e tente outra vez.",
  INVALID_BACKUP_CODE: "Este código de recuperação não é válido ou já foi usado.",
  ACCOUNT_TEMPORARILY_LOCKED: "Demasiados códigos errados seguidos. Por segurança, espere 15 minutos e tente outra vez.",
  INVALID_TWO_FACTOR_COOKIE: "O tempo para confirmar o código acabou. Entre outra vez com o email e a senha.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Demasiadas tentativas. Entre outra vez com o email e a senha.",
  // Convites
  INVITATION_NOT_FOUND: "Este convite não existe, já foi usado ou expirou.",
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION: "Este convite foi enviado para outro email. Entre com a conta desse email.",
  EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION: "Confirme primeiro o seu email e depois volte a este convite.",
  ROLE_NOT_INVITABLE: "Esse papel não pode ser dado por convite.",
};

export type AuthErrorLike = { code?: string | null; status?: number | null; message?: string | null } | null | undefined;

export function authErrorMessage(error: AuthErrorLike): string {
  if (error?.code && BY_CODE[error.code]) return BY_CODE[error.code];
  if (error?.status === 429) return BY_CODE.TOO_MANY_REQUESTS;
  if (error?.status === 403) return BY_CODE.EMAIL_NOT_VERIFIED;
  return "Não foi possível concluir agora. Tente de novo dentro de momentos.";
}

export const MIN_PASSWORD_LENGTH = 10;

export function passwordProblem(password: string, confirmation?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return BY_CODE.PASSWORD_TOO_SHORT;
  if (confirmation !== undefined && password !== confirmation) return "As duas senhas não são iguais.";
  return null;
}

export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Só aceita caminhos internos para o regresso depois de entrar (evita redireccionamentos abertos). */
export function safeReturnPath(value: string | null | undefined, fallback = "/app/dashboard"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}

/** Até duas iniciais para o avatar: «Ana Maria Costa» dá «AC». */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toLocaleUpperCase("pt");
}
