/**
 * Endereço `otpauth://` que o Better Auth devolve ao activar o 2FA. Antes de o transformar num código QR,
 * o servidor confirma que é um endereço TOTP do VN INVOICE e da conta com sessão: a acção não serve
 * para gerar QR de endereços arbitrários.
 */
export const TOTP_ISSUER = "VN INVOICE";

const MAX_LENGTH = 512;

export function isOwnTotpUri(value: unknown, accountEmail: string, issuer: string = TOTP_ISSUER): value is string {
  if (typeof value !== "string" || value.length > MAX_LENGTH || !accountEmail) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "otpauth:" || url.host !== "totp") return false;

  let label: string;
  try {
    label = decodeURIComponent(url.pathname.replace(/^\//, ""));
  } catch {
    return false;
  }
  if (label !== `${issuer}:${accountEmail}`) return false;
  if (url.searchParams.get("issuer") !== issuer) return false;
  return /^[A-Z2-7]{16,}$/.test(url.searchParams.get("secret") ?? "");
}
