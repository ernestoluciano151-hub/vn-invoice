/**
 * Força da senha mostrada enquanto a pessoa escreve (puro, sem I/O). É um conselho: o servidor só exige o
 * comprimento mínimo (`minPasswordLength` do Better Auth). Nada aqui sai do browser.
 *
 * - fraca: curta, só um tipo de caracter, um padrão óbvio ou uma senha muito usada;
 * - forte: dois tipos (letras, números ou símbolos), ou os três mas ainda curta;
 * - segura: letras, números e símbolos com 10 ou mais caracteres, ou uma frase longa (16 ou mais).
 */

export type PasswordStrength = "weak" | "strong" | "secure";

export const PASSWORD_STRENGTH_LABEL: Record<PasswordStrength, string> = {
  weak: "Senha fraca",
  strong: "Senha forte",
  secure: "Senha segura",
};

export const PASSWORD_ADVICE = "Use letras, números e símbolos.";

const SECURE_LENGTH = 10;
const PASSPHRASE_LENGTH = 16;

// Senhas das listas públicas mais usadas e variantes locais óbvias (comparadas sem maiúsculas).
const COMMON = new Set([
  "123456", "1234567", "12345678", "123456789", "1234567890", "654321", "111111", "000000", "121212", "123123",
  "password", "password1", "passw0rd", "qwerty", "qwerty123", "abc123", "abcdef", "iloveyou", "admin", "admin123",
  "welcome", "letmein", "senha", "senha123", "minhasenha", "angola", "angola123", "luanda", "luanda123", "kwanza",
]);

function kinds(password: string): number {
  let count = 0;
  if (/\p{L}/u.test(password)) count++;
  if (/\p{N}/u.test(password)) count++;
  if (/[^\p{L}\p{N}]/u.test(password)) count++;
  return count;
}

/** Repetições (aaaaaa) e sequências (123456, abcdef, 654321). */
function obvious(password: string): boolean {
  if (/^(.)\1+$/u.test(password)) return true;
  const codes = [...password.toLowerCase()].map((c) => c.codePointAt(0)!);
  if (codes.length < 4) return false;
  const step = codes[1] - codes[0];
  return Math.abs(step) === 1 && codes.every((c, i) => i === 0 || c - codes[i - 1] === step);
}

export function passwordStrength(password: string, minLength: number): PasswordStrength {
  if (password.length < minLength || COMMON.has(password.toLowerCase()) || obvious(password)) return "weak";
  const types = kinds(password);
  if (types === 3 && password.length >= SECURE_LENGTH) return "secure";
  if (types >= 2 && password.length >= PASSPHRASE_LENGTH) return "secure";
  if (types >= 2) return "strong";
  return password.length >= PASSPHRASE_LENGTH ? "strong" : "weak";
}
