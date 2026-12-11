import { createHash, createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { MIN_RSA_BITS } from "../signing/jws.ts";

/**
 * Leitura do ficheiro da chave privada de um contribuinte, carregado pela equipa no backoffice (F6). Puro, sem I/O.
 *
 * A documentação da AGT («Gestão de Certificados e Chaves») pede RSA com pelo menos 2048 bits e recomenda PEM. O
 * formato em que o portal do contribuinte entrega a chave ainda não é conhecido (P-AGT-09): por decisão interna, até
 * lá só se aceita PEM (PKCS#8 ou PKCS#1, cifrado com senha ou não). A senha serve só para abrir o ficheiro aqui: não
 * se guarda; guarda-se a chave em PKCS#8, cifrada pelo cofre (`envelope.ts`).
 *
 * As mensagens nunca repetem o conteúdo do ficheiro nem a mensagem original do OpenSSL.
 */
export const MAX_KEY_FILE_BYTES = 16 * 1024;

export type TaxpayerKeyMaterial = {
  /** Chave privada em PKCS#8 DER, sem senha. Quem chama apaga-a depois de a cifrar. */
  pkcs8Der: Buffer;
  /** SHA-256 da chave pública (SPKI DER), em hexadecimal: identifica a chave sem a revelar. */
  fingerprint: string;
  modulusBits: number;
};

export type KeyFileResult = { ok: true; value: TaxpayerKeyMaterial } | { ok: false; error: string };

export const KEY_FILE_MESSAGES = {
  empty: "Escolha o ficheiro da chave privada.",
  tooBig: "O ficheiro é grande demais para ser uma chave privada.",
  notPem: "O ficheiro não é uma chave privada em PEM. Por agora só se aceita PEM.",
  publicKey: "Este ficheiro é uma chave pública. Carregue a chave privada.",
  needsPassphrase: "A chave está protegida por senha. Indique a senha do ficheiro.",
  unreadable: "Não foi possível abrir a chave. Confirme o ficheiro e a senha.",
  notRsa: "A AGT exige chaves RSA.",
  weak: `A chave tem menos de ${MIN_RSA_BITS} bits, o mínimo da AGT.`,
} as const;

/** Assinatura do PEM de uma chave privada (PKCS#8, PKCS#8 cifrado ou PKCS#1). */
const PRIVATE_PEM = /-----BEGIN (ENCRYPTED PRIVATE KEY|PRIVATE KEY|RSA PRIVATE KEY)-----/;

export function fingerprintOf(publicKey: KeyObject): string {
  return createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex");
}

export function readTaxpayerKeyFile(file: Buffer | string, passphrase?: string): KeyFileResult {
  const bytes = typeof file === "string" ? Buffer.from(file, "utf8") : file;
  if (!bytes.length) return { ok: false, error: KEY_FILE_MESSAGES.empty };
  if (bytes.length > MAX_KEY_FILE_BYTES) return { ok: false, error: KEY_FILE_MESSAGES.tooBig };
  const pem = bytes.toString("utf8");
  if (!PRIVATE_PEM.test(pem)) {
    return { ok: false, error: /-----BEGIN (PUBLIC KEY|RSA PUBLIC KEY|CERTIFICATE)-----/.test(pem) ? KEY_FILE_MESSAGES.publicKey : KEY_FILE_MESSAGES.notPem };
  }
  const encrypted = /-----BEGIN ENCRYPTED PRIVATE KEY-----|Proc-Type:\s*4,ENCRYPTED/.test(pem);
  const secret = passphrase?.length ? passphrase : undefined;
  if (encrypted && !secret) return { ok: false, error: KEY_FILE_MESSAGES.needsPassphrase };

  let key: KeyObject;
  try {
    key = createPrivateKey(secret ? { key: pem, format: "pem", passphrase: secret } : { key: pem, format: "pem" });
  } catch {
    return { ok: false, error: KEY_FILE_MESSAGES.unreadable };
  }
  if (key.asymmetricKeyType !== "rsa") return { ok: false, error: KEY_FILE_MESSAGES.notRsa };
  const modulusBits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  if (modulusBits < MIN_RSA_BITS) return { ok: false, error: KEY_FILE_MESSAGES.weak };
  return {
    ok: true,
    value: {
      pkcs8Der: key.export({ type: "pkcs8", format: "der" }),
      fingerprint: fingerprintOf(createPublicKey(key)),
      modulusBits,
    },
  };
}

/** Impressão digital curta para mostrar (os primeiros 16 hex, em grupos de 4). */
export function shortFingerprint(fingerprint: string): string {
  return fingerprint.slice(0, 16).match(/.{1,4}/g)?.join(" ") ?? "";
}
