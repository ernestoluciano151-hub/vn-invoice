/**
 * Mensagens em português para os erros do Better Auth e regras simples dos formulários de conta.
 * Nunca revelam se um email existe (excepto no registo, onde o Better Auth já o indica).
 */
const BY_CODE: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "O email ou a senha não estão certos.",
  EMAIL_NOT_VERIFIED: "Ainda não confirmou o seu email. Enviámos um novo link para a sua caixa de correio.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este email. Experimente entrar ou recuperar a senha.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este email. Experimente entrar ou recuperar a senha.",
  PASSWORD_TOO_SHORT: "A senha é curta demais. Use pelo menos 6 caracteres.",
  PASSWORD_TOO_LONG: "A senha é longa demais. Use no máximo 64 caracteres.",
  INVALID_EMAIL: "Este email não parece válido.",
  // Registo (D-26)
  EMAIL_TAKEN: "Já existe uma conta com este email.",
  TAX_ID_TAKEN: "Já existe uma conta com este NIF.",
  TAX_ID_REQUIRED: "Indique o NIF.",
  TAX_ID_INVALID: "Este NIF não parece válido. Use só letras, números e hífen.",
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
  TERMS_NOT_ACCEPTED: "Para criar a conta, tem de aceitar os Termos e Condições.",
  SUBSCRIPTION_PAUSED: "A conta desta empresa está pausada até a subscrição ser regularizada. Fale com o proprietário da empresa.",
  USER_LIMIT_REACHED: "Chegou ao limite de utilizadores do seu plano. Cancele um convite ou retire alguém da equipa para convidar outra pessoa.",
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: "Esta empresa já chegou ao limite de utilizadores do plano. Peça a quem o convidou para libertar um lugar.",
  INVITATION_LIMIT_REACHED: "Esta empresa tem convites a mais por aceitar. Cancele algum antes de enviar outro.",
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: "Esta pessoa já faz parte da equipa.",
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: "Já existe um convite para este email. Pode reenviá-lo na lista de convites.",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION: "O seu papel nesta empresa não permite convidar pessoas.",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: "Esse papel não pode ser dado por convite.",
  YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION: "O seu papel nesta empresa não permite cancelar convites.",
  // Equipa
  MEMBER_NOT_FOUND: "Esta pessoa já não faz parte da equipa.",
  ROLE_NOT_ASSIGNABLE: "Esse papel não pode ser dado.",
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER: "Não pode mudar o papel desta pessoa.",
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER: "Não pode retirar esta pessoa da equipa.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: "O proprietário não pode ser retirado da empresa.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: "A empresa não pode ficar sem proprietário.",
};

export type AuthErrorLike = { code?: string | null; status?: number | null; message?: string | null } | null | undefined;

/** Códigos de uma conta que já existe: a mensagem leva o botão para entrar nela. */
export const EXISTING_ACCOUNT_CODES = new Set(["EMAIL_TAKEN", "TAX_ID_TAKEN", "USER_ALREADY_EXISTS", "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"]);

export function authErrorMessage(error: AuthErrorLike): string {
  if (error?.code && BY_CODE[error.code]) return BY_CODE[error.code];
  if (error?.status === 429) return BY_CODE.TOO_MANY_REQUESTS;
  if (error?.status === 403) return BY_CODE.EMAIL_NOT_VERIFIED;
  return "Não foi possível concluir agora. Tente de novo dentro de momentos.";
}

export const MIN_PASSWORD_LENGTH = 6;
/** Limite alto de propósito: aceita frases e gestores de senhas (NIST 800-63B pede pelo menos 64). */
export const MAX_PASSWORD_LENGTH = 64;

/** Texto de ajuda dos campos de senha nova. */
export const PASSWORD_LENGTH_HINT = `Entre ${MIN_PASSWORD_LENGTH} e ${MAX_PASSWORD_LENGTH} caracteres.`;

export function passwordProblem(password: string, confirmation?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return BY_CODE.PASSWORD_TOO_SHORT;
  if (password.length > MAX_PASSWORD_LENGTH) return BY_CODE.PASSWORD_TOO_LONG;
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
