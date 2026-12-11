import { createPrivateKey, randomUUID } from "node:crypto";
import { SigningKey } from "../signing/jws.ts";
import { credentialAad, KeyVaultError, openPrivateKey, parseMasterKey, sealPrivateKey } from "./envelope.ts";
import { KeyNotConfiguredError, type TaxpayerKeyProvider } from "./key-provider.ts";
import type { TaxpayerKeyMaterial } from "./taxpayer-key-file.ts";

/**
 * Cofre das chaves dos contribuintes na base (F6): gravar, retirar e abrir para assinar. Recebe o cliente da base
 * (o da transacção, quando há uma); não decide permissões nem audita: isso é de quem chama (backoffice).
 *
 * A chave aberta vive só o tempo de construir o `SigningKey` (que a esconde de logs e JSON); o PKCS#8 decifrado é
 * apagado da memória logo a seguir.
 */
export type CredentialEnvironment = "homologation";

type CredentialRow = {
  id: string;
  tenantId: string;
  taxRegistrationNumber: string;
  environment: string;
  masterKeyId: string;
  wrappedDek: Uint8Array | null;
  ciphertext: Uint8Array | null;
};

/** O mínimo do cliente Prisma que o cofre usa (serve o cliente base, o da empresa e o da transacção). */
export type CredentialDb = {
  agtTaxpayerCredential: {
    findFirst(args: { where: Record<string, unknown>; select?: Record<string, boolean> }): Promise<unknown>;
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  };
};

export const CREDENTIAL_MESSAGES = {
  missing: "A chave AGT da empresa ainda não está guardada no servidor.",
  otherNif: "A chave guardada é de outro NIF. Carregue a chave do NIF actual da empresa.",
  vault: "Não foi possível abrir a chave AGT guardada. Avise a equipa técnica.",
} as const;

/** Grava uma chave nova, cifrada. Quem chama retira antes a que estiver em uso (a base só aceita uma). */
export async function storeCredential(
  db: CredentialDb,
  input: { tenantId: string; taxRegistrationNumber: string; environment: CredentialEnvironment; material: TaxpayerKeyMaterial; uploadedBy: string; masterKey: Buffer; now?: Date },
): Promise<{ id: string }> {
  const id = randomUUID();
  const aad = credentialAad({ tenantId: input.tenantId, taxRegistrationNumber: input.taxRegistrationNumber, environment: input.environment, credentialId: id });
  const sealed = sealPrivateKey(input.material.pkcs8Der, input.masterKey, aad);
  await db.agtTaxpayerCredential.create({
    data: {
      tenantId: input.tenantId,
      id,
      taxRegistrationNumber: input.taxRegistrationNumber,
      environment: input.environment,
      publicKeyFingerprint: input.material.fingerprint,
      modulusBits: input.material.modulusBits,
      masterKeyId: sealed.masterKeyId,
      wrappedDek: new Uint8Array(sealed.wrappedDek),
      ciphertext: new Uint8Array(sealed.ciphertext),
      uploadedBy: input.uploadedBy,
      ...(input.now ? { uploadedAt: input.now } : {}),
    },
  });
  return { id };
}

/** Retira a chave em uso (apaga os cifrados). Devolve quantas retirou: 0 ou 1. */
export async function revokeActiveCredential(db: CredentialDb, input: { tenantId: string; environment: CredentialEnvironment; revokedBy: string; now?: Date }): Promise<number> {
  const { count } = await db.agtTaxpayerCredential.updateMany({
    where: { tenantId: input.tenantId, environment: input.environment, revokedAt: null },
    data: { revokedAt: input.now ?? new Date(), revokedBy: input.revokedBy, wrappedDek: null, ciphertext: null },
  });
  return count;
}

/**
 * Fornecedor de chaves do contribuinte a partir do cofre. Confere a empresa (pelo cliente e pela linha), o NIF e o
 * ambiente; os dados autenticados do cifrado conferem-nos outra vez.
 */
export class DbTaxpayerKeyProvider implements TaxpayerKeyProvider {
  readonly #db: CredentialDb;
  readonly #environment: CredentialEnvironment;
  readonly #masterKey: () => string | undefined;
  readonly #log: (message: string) => void;

  constructor(db: CredentialDb, environment: CredentialEnvironment, masterKey: () => string | undefined, log: (message: string) => void = (m) => console.error(m)) {
    this.#db = db;
    this.#environment = environment;
    this.#masterKey = masterKey;
    this.#log = log;
  }

  async getTaxpayerKey(tenantId: string, taxRegistrationNumber: string): Promise<SigningKey> {
    const row = (await this.#db.agtTaxpayerCredential.findFirst({
      where: { tenantId, environment: this.#environment, revokedAt: null },
      select: { id: true, tenantId: true, taxRegistrationNumber: true, environment: true, masterKeyId: true, wrappedDek: true, ciphertext: true },
    })) as CredentialRow | null;
    if (!row || row.tenantId !== tenantId || !row.wrappedDek || !row.ciphertext) throw new KeyNotConfiguredError(CREDENTIAL_MESSAGES.missing);
    // Uma empresa nunca assina com a chave de outro NIF (também quando o NIF da empresa mudou depois do carregamento).
    if (row.taxRegistrationNumber !== taxRegistrationNumber) throw new KeyNotConfiguredError(CREDENTIAL_MESSAGES.otherNif);

    let der: Buffer | null = null;
    try {
      const master = parseMasterKey(this.#masterKey());
      try {
        der = openPrivateKey(
          { masterKeyId: row.masterKeyId, wrappedDek: Buffer.from(row.wrappedDek), ciphertext: Buffer.from(row.ciphertext) },
          master,
          credentialAad({ tenantId: row.tenantId, taxRegistrationNumber: row.taxRegistrationNumber, environment: row.environment, credentialId: row.id }),
        );
      } finally {
        master.fill(0);
      }
      return SigningKey.fromKeyObject(createPrivateKey({ key: der, format: "der", type: "pkcs8" }), "taxpayer");
    } catch (error) {
      // O motivo vai para o log do servidor (sem bytes); a interface só diz que não abriu.
      this.#log(`[agt/keys] não abriu a chave ${row.id} da empresa ${tenantId}: ${error instanceof KeyVaultError ? error.message : error instanceof Error ? error.name : "erro"}`);
      throw new KeyNotConfiguredError(CREDENTIAL_MESSAGES.vault);
    } finally {
      der?.fill(0);
    }
  }
}
