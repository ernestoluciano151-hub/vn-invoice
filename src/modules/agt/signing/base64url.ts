/** Base64URL sem padding (RFC 4648 §5), como exige a doc. AGT ("Erros comuns": não usar Base64 normal). */
export function base64UrlEncode(input: string | Uint8Array): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return buf.toString("base64url");
}

const BASE64URL = /^[A-Za-z0-9_-]*$/;

export function base64UrlDecode(input: string): Buffer {
  if (!BASE64URL.test(input)) throw new Error("Texto não é Base64URL válido.");
  return Buffer.from(input, "base64url");
}
