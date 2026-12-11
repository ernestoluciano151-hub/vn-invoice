import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Cifra em envelope das chaves privadas dos contribuintes (F6, docs/agt/authentication.md §3; decisões do responsável
 * a 10/12/2026: chave-mestra num Docker secret, carregamento só pela equipa no backoffice, a chave substituída deixa
 * de existir). Puro, sem I/O.
 *
 * Cada chave privada é cifrada com uma chave de dados própria (DEK, AES-256-GCM, 32 bytes aleatórios); a DEK é
 * cifrada com a chave-mestra (`AGT_KEY_ENCRYPTION_KEY`, fora da base e das cópias da base). Os dois cifrados levam
 * como dados autenticados a empresa, o NIF, o ambiente e o id da linha: copiados para outra linha, não abrem.
 *
 * Formato de cada blob: versão (1 byte) · IV (12) · etiqueta GCM (16) · cifrado.
 */
const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export class KeyVaultError extends Error {
  override name = "KeyVaultError";
}

/** A chave-mestra vem em base64 (32 bytes: `openssl rand -base64 32`). Nunca aparece nas mensagens. */
export function parseMasterKey(value: string | undefined): Buffer {
  const text = value?.trim();
  if (!text) throw new KeyVaultError("A chave-mestra do cofre AGT não está configurada no servidor.");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw new KeyVaultError("A chave-mestra do cofre AGT não está em base64.");
  const key = Buffer.from(text, "base64");
  if (key.length !== KEY_BYTES) throw new KeyVaultError(`A chave-mestra do cofre AGT tem de ter ${KEY_BYTES} bytes.`);
  return key;
}

/** Identificador público da chave-mestra (16 hex do SHA-256), para saber com qual se cifrou cada linha. */
export function masterKeyId(master: Buffer): string {
  return createHash("sha256").update("vn-invoice/agt-kek/v1").update(master).digest("hex").slice(0, 16);
}

/** Dados autenticados: prendem o cifrado à empresa, ao NIF, ao ambiente e à linha. */
export function credentialAad(input: { tenantId: string; taxRegistrationNumber: string; environment: string; credentialId: string }): Buffer {
  return Buffer.from(["vn-invoice/agt-taxpayer-key/v1", input.tenantId, input.taxRegistrationNumber, input.environment, input.credentialId].join("\u0000"), "utf8");
}

function seal(plain: Buffer, key: Buffer, aad: Buffer): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
}

function open(blob: Buffer, key: Buffer, aad: Buffer): Buffer {
  if (blob.length <= 1 + IV_BYTES + TAG_BYTES || blob[0] !== VERSION) throw new KeyVaultError("O cifrado guardado não tem o formato esperado.");
  const iv = blob.subarray(1, 1 + IV_BYTES);
  const tag = blob.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const body = blob.subarray(1 + IV_BYTES + TAG_BYTES);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    // Chave-mestra errada, cifrado alterado ou linha trocada: a mesma resposta, sem pormenores.
    throw new KeyVaultError("Não foi possível abrir a chave guardada.");
  }
}

export type SealedKey = { masterKeyId: string; wrappedDek: Buffer; ciphertext: Buffer };

/** Cifra a chave privada (PKCS#8 DER) e apaga a DEK da memória. */
export function sealPrivateKey(pkcs8Der: Buffer, master: Buffer, aad: Buffer): SealedKey {
  const dek = randomBytes(KEY_BYTES);
  try {
    return { masterKeyId: masterKeyId(master), ciphertext: seal(pkcs8Der, dek, aad), wrappedDek: seal(dek, master, aad) };
  } finally {
    dek.fill(0);
  }
}

/** Abre a chave privada (PKCS#8 DER). Quem chama apaga o resultado depois de o usar. */
export function openPrivateKey(sealed: SealedKey, master: Buffer, aad: Buffer): Buffer {
  if (sealed.masterKeyId !== masterKeyId(master)) {
    throw new KeyVaultError("A chave guardada foi cifrada com outra chave-mestra.");
  }
  const dek = open(sealed.wrappedDek, master, aad);
  try {
    if (dek.length !== KEY_BYTES) throw new KeyVaultError("O cifrado guardado não tem o formato esperado.");
    return open(sealed.ciphertext, dek, aad);
  } finally {
    dek.fill(0);
  }
}
