import { readFile } from "node:fs/promises";
import { SigningKey } from "../signing/jws.ts";

/**
 * Fornecimento de chaves privadas.
 *
 * Dois tipos distintos [DOC — Gestão de Certificados e Chaves]:
 * - Chave do PRODUTOR (VN INVOICE): `jwsSoftwareSignature`. Uma por ambiente.
 * - Chave do CONTRIBUINTE (cada empresa): `jwsDocumentSignature` e `jwsSignature`.
 *   Emitida pela AGT. Uma por tenant, nunca partilhada (INSTRUCOES §6).
 */
export interface SoftwareKeyProvider {
  getSoftwareKey(): Promise<SigningKey>;
}

export interface TaxpayerKeyProvider {
  /** Devolve a chave do contribuinte titular do tenant. Lança erro se não existir. */
  getTaxpayerKey(tenantId: string, taxRegistrationNumber: string): Promise<SigningKey>;
}

export class KeyNotConfiguredError extends Error {
  override name = "KeyNotConfiguredError";
}

/** Lê a chave do produtor de um ficheiro montado em runtime (Docker secret). */
export class FileSoftwareKeyProvider implements SoftwareKeyProvider {
  #cached: SigningKey | null = null;
  readonly #path: string;
  readonly #passphrase: string | undefined;

  constructor(path: string, passphrase?: string) {
    this.#path = path;
    this.#passphrase = passphrase;
  }

  async getSoftwareKey(): Promise<SigningKey> {
    if (!this.#cached) {
      const pem = await readFile(this.#path, "utf8");
      this.#cached = SigningKey.fromPem(pem, "software", this.#passphrase);
    }
    return this.#cached;
  }
}

/**
 * Implementação em memória para testes. A implementação de produção (Fase 4/5)
 * lê a chave cifrada da tabela `agt_taxpayer_credentials` e decifra-a com a
 * chave-mestra (envelope encryption) — ver docs/agt/authentication.md.
 */
export class InMemoryTaxpayerKeyProvider implements TaxpayerKeyProvider {
  readonly #keys = new Map<string, { nif: string; key: SigningKey }>();

  register(tenantId: string, taxRegistrationNumber: string, key: SigningKey) {
    this.#keys.set(tenantId, { nif: taxRegistrationNumber, key });
  }

  async getTaxpayerKey(tenantId: string, taxRegistrationNumber: string): Promise<SigningKey> {
    const entry = this.#keys.get(tenantId);
    if (!entry) throw new KeyNotConfiguredError("A empresa não tem chave AGT configurada.");
    // Uma empresa nunca assina com a chave de outro NIF.
    if (entry.nif !== taxRegistrationNumber) {
      throw new KeyNotConfiguredError("O NIF pedido não corresponde ao titular da chave desta empresa.");
    }
    return entry.key;
  }
}

/**
 * Chave do contribuinte enquanto não houver onde a guardar (F6 por fazer, docs/agt/plano-homologacao.md): recusa
 * sempre, para a interface mostrar o estado real em vez de fingir uma consulta.
 */
export class UnavailableTaxpayerKeyProvider implements TaxpayerKeyProvider {
  async getTaxpayerKey(): Promise<SigningKey> {
    throw new KeyNotConfiguredError("A chave AGT da empresa ainda não está guardada no servidor.");
  }
}

/** Chave do produtor a partir do ambiente (`AGT_SOFTWARE_PRIVATE_KEY_PATH`), lida só quando for precisa. */
export function softwareKeyProviderFromEnv(env: Record<string, string | undefined>): SoftwareKeyProvider {
  const path = env.AGT_SOFTWARE_PRIVATE_KEY_PATH?.trim();
  if (!path) {
    return {
      getSoftwareKey: async () => {
        throw new KeyNotConfiguredError("A chave do produtor não está configurada.");
      },
    };
  }
  return new FileSoftwareKeyProvider(path, env.AGT_PRIVATE_KEY_PASSPHRASE || undefined);
}
