import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import { inspect } from "node:util";
import { base64UrlDecode, base64UrlEncode } from "./base64url.ts";
import { canonicalize, type CanonicalOptions } from "./canonical-json.ts";

/** [DOC] RS256 com RSA de pelo menos 2048 bits. */
export const MIN_RSA_BITS = 2048;

export class JwsError extends Error {
  override name = "JwsError";
}

/**
 * Chave privada embrulhada: nunca aparece em logs, JSON ou console.
 * O PEM original não é guardado.
 */
export class SigningKey {
  readonly #key: KeyObject;
  readonly label: string;

  private constructor(key: KeyObject, label: string) {
    this.#key = key;
    this.label = label;
  }

  static fromPem(pem: string, label: string, passphrase?: string): SigningKey {
    let key: KeyObject;
    try {
      key = createPrivateKey(passphrase ? { key: pem, passphrase } : pem);
    } catch {
      // Não propagar a mensagem original: pode conter fragmentos da chave.
      throw new JwsError(`Não foi possível ler a chave privada "${label}".`);
    }
    assertKeyStrength(key);
    return new SigningKey(key, label);
  }

  static fromKeyObject(key: KeyObject, label: string): SigningKey {
    if (key.type !== "private") throw new JwsError("A assinatura exige uma chave privada.");
    assertKeyStrength(key);
    return new SigningKey(key, label);
  }

  /** Uso interno do módulo de assinatura. */
  sign(data: Buffer): Buffer {
    return sign("sha256", data, this.#key);
  }

  publicKey(): KeyObject {
    return createPublicKey(this.#key);
  }

  toJSON() {
    return `[SigningKey ${this.label}: REDACTED]`;
  }
  toString() {
    return this.toJSON();
  }
  [inspect.custom]() {
    return this.toJSON();
  }
}

export function assertKeyStrength(key: KeyObject): void {
  if (key.asymmetricKeyType !== "rsa") throw new JwsError("A AGT exige chaves RSA (RS256).");
  const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  if (bits < MIN_RSA_BITS) {
    throw new JwsError(`Chave RSA de ${bits} bits rejeitada: mínimo ${MIN_RSA_BITS} bits.`);
  }
}

export type JwsHeader = { alg: "RS256"; typ: "JWT" | "JOSE" };

export type SignOptions = { typ: JwsHeader["typ"]; canonical?: CanonicalOptions };

/** JWS Compact Serialization: base64url(header).base64url(payload).base64url(signature). */
export function signJws(payload: Record<string, unknown>, key: SigningKey, options: SignOptions): string {
  // Ordem do cabeçalho conforme o texto da doc.: {"alg":"RS256","typ":...}
  const header: JwsHeader = { alg: "RS256", typ: options.typ };
  const signingInput = `${base64UrlEncode(canonicalize(header))}.${base64UrlEncode(
    canonicalize(payload, options.canonical),
  )}`;
  const signature = key.sign(Buffer.from(signingInput, "ascii"));
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export type VerifyResult =
  | { valid: true; header: JwsHeader; payload: Record<string, unknown> }
  | { valid: false; reason: string };

export function verifyJws(token: string, publicKey: KeyObject | string): VerifyResult {
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false, reason: "Formato JWS compacto inválido." };
  const [h, p, s] = parts;
  let header: JwsHeader;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(h).toString("utf8"));
    payload = JSON.parse(base64UrlDecode(p).toString("utf8"));
  } catch {
    return { valid: false, reason: "Cabeçalho ou payload ilegível." };
  }
  if (header.alg !== "RS256") return { valid: false, reason: `Algoritmo não permitido: ${String(header.alg)}.` };

  const key = typeof publicKey === "string" ? createPublicKey(publicKey) : publicKey;
  try {
    assertKeyStrength(key);
  } catch (e) {
    return { valid: false, reason: (e as Error).message };
  }
  let sig: Buffer;
  try {
    sig = base64UrlDecode(s);
  } catch {
    return { valid: false, reason: "Assinatura não é Base64URL." };
  }
  const ok = verify("sha256", Buffer.from(`${h}.${p}`, "ascii"), key, sig);
  return ok ? { valid: true, header, payload } : { valid: false, reason: "Assinatura inválida." };
}
