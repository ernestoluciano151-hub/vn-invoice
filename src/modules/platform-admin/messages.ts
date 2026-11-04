/**
 * Mensagens dos formulários de conta da equipa. Usa as mesmas traduções dos erros do Better Auth da área de
 * cliente e acrescenta as regras próprias do backoffice (senha mais longa, 2FA obrigatório).
 */
import { authErrorMessage, type AuthErrorLike } from "@/modules/identity/messages";
import { PLATFORM_MAX_PASSWORD, PLATFORM_MIN_PASSWORD } from "./domain/session-policy";

const PLATFORM_CODES: Record<string, string> = {
  PASSWORD_TOO_SHORT: `A senha é curta demais. Use pelo menos ${PLATFORM_MIN_PASSWORD} caracteres.`,
  PASSWORD_TOO_LONG: `A senha é longa demais. Use no máximo ${PLATFORM_MAX_PASSWORD} caracteres.`,
  TRUST_DEVICE_NOT_ALLOWED: "No backoffice o código pede-se sempre, em todos os dispositivos.",
  TWO_FACTOR_ALREADY_ENABLED: "A verificação em dois passos já está activa nesta conta.",
  FAILED_TO_CREATE_SESSION: "O email ou a senha não estão certos.",
};

export const PLATFORM_PASSWORD_HINT = `Entre ${PLATFORM_MIN_PASSWORD} e ${PLATFORM_MAX_PASSWORD} caracteres.`;

export function platformAuthErrorMessage(error: AuthErrorLike): string {
  if (error?.code && PLATFORM_CODES[error.code]) return PLATFORM_CODES[error.code];
  return authErrorMessage(error);
}

export function platformPasswordProblem(password: string): string | null {
  if (password.length < PLATFORM_MIN_PASSWORD) return PLATFORM_CODES.PASSWORD_TOO_SHORT;
  if (password.length > PLATFORM_MAX_PASSWORD) return PLATFORM_CODES.PASSWORD_TOO_LONG;
  return null;
}
