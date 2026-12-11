/**
 * Arranque da tarefa de submissão à AGT (F2, F3 e a reconciliação do F8) com o cofre das chaves (F6).
 * docs/agt/plano-homologacao.md: «liga-se com o F6, só com AGT_ENVIRONMENT em homologação e com a lista de
 * empresas do ensaio».
 *
 * A tarefa envia documentos sem ninguém carregar num botão, por isso só nasce com tudo isto:
 * - `AGT_WORKER_ENABLED=true` (interruptor próprio, desligado por omissão, para o ensaio começar quando o
 *   responsável quiser e não por ter ficado a configuração de homologação no servidor de desenvolvimento);
 * - um servidor que não seja de produção (`NODE_ENV` diferente de `production`, como a emissão em `issue-mode.ts`);
 * - configuração da AGT válida e em homologação;
 * - a lista de empresas do ensaio (`AGT_TRIAL_TENANT_IDS`) com pelo menos uma;
 * - a chave-mestra do cofre (`AGT_KEY_ENCRYPTION_KEY`) válida.
 *
 * Só as empresas do ensaio saem para a AGT, cada uma com a sua chave do cofre, lida pelo cliente isolado da
 * empresa. O motivo de não arrancar nunca leva valores de variáveis, só os nomes.
 */
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { scopedToTenant } from "../../tenancy/tenant-client.ts";
import { AgtConfigError, loadAgtConfig, type AgtConfig } from "../config/environments.ts";
import { trialTenantIds } from "../emission/issue-mode.ts";
import type { FetchLike } from "../http/client.ts";
import { DbTaxpayerKeyProvider, type CredentialDb } from "../keys/credential-repository.ts";
import { parseMasterKey } from "../keys/envelope.ts";
import { softwareKeyProviderFromEnv, type TaxpayerKeyProvider } from "../keys/key-provider.ts";
import { createStoredDocumentSource } from "./stored-document-source.ts";
import { createAgtSubmissionWorker } from "./submission-worker.ts";

type Env = Record<string, string | undefined>;

/** `reason` nulo: o interruptor está desligado e não há nada a dizer no arranque. */
export type AgtWorkerPlan = { run: false; reason: string | null } | { run: true; config: AgtConfig; tenantIds: string[] };

export function agtWorkerPlan(env: Env): AgtWorkerPlan {
  if (env.AGT_WORKER_ENABLED !== "true") return { run: false, reason: null };
  if (env.NODE_ENV === "production") return { run: false, reason: "a tarefa da AGT não corre num servidor de produção" };
  let config: AgtConfig;
  try {
    config = loadAgtConfig(env);
  } catch (error) {
    return { run: false, reason: `configuração da AGT inválida (${error instanceof AgtConfigError ? error.message : "erro desconhecido"})` };
  }
  if (config.environment !== "homologation") return { run: false, reason: `a tarefa só corre em homologação (AGT_ENVIRONMENT=${config.environment})` };
  const tenantIds = trialTenantIds(env);
  if (tenantIds.length === 0) return { run: false, reason: "AGT_TRIAL_TENANT_IDS está vazio" };
  try {
    parseMasterKey(env.AGT_KEY_ENCRYPTION_KEY).fill(0);
  } catch {
    return { run: false, reason: "a chave-mestra AGT_KEY_ENCRYPTION_KEY falta ou é inválida" };
  }
  return { run: true, config, tenantIds };
}

/**
 * Chave do contribuinte tirada do cofre pelo cliente isolado da empresa pedida: a tarefa trabalha com o cliente
 * da plataforma, mas a leitura da chave fica presa à empresa.
 */
export function vaultTaxpayerKeys(db: PrismaClient, masterKey: () => string | undefined, log?: (message: string) => void): TaxpayerKeyProvider {
  return {
    getTaxpayerKey: (tenantId, taxRegistrationNumber) =>
      new DbTaxpayerKeyProvider(scopedToTenant(db, tenantId) as unknown as CredentialDb, "homologation", masterKey, log).getTaxpayerKey(tenantId, taxRegistrationNumber),
  };
}

/**
 * O mesmo motivo repetido a cada volta (por exemplo, uma empresa do ensaio ainda sem chave) só aparece uma vez em
 * cada `windowMs`. Os motivos diferentes aparecem sempre.
 */
export function throttledLog(log: (message: string) => void, windowMs: number, now: () => number = Date.now): (message: string) => void {
  const last = new Map<string, number>();
  return (message) => {
    const at = now();
    const previous = last.get(message);
    if (previous !== undefined && at - previous < windowMs) return;
    if (last.size > 500) last.clear();
    last.set(message, at);
    log(message);
  };
}

/**
 * Uma função que não corre duas vezes ao mesmo tempo: se a volta anterior ainda não acabou, a nova não começa
 * (devolve `undefined`). As voltas da tarefa já são seguras em paralelo; isto só evita acumular trabalho quando a
 * AGT demora mais do que o intervalo.
 */
export function oneAtATime<T>(fn: () => Promise<T>): () => Promise<T | undefined> {
  let running = false;
  return async () => {
    if (running) return undefined;
    running = true;
    try {
      return await fn();
    } finally {
      running = false;
    }
  };
}

export type AgtWorkerStartupDeps = { fetch?: FetchLike; now?: () => Date; log?: (message: string) => void };

/** A tarefa montada como no arranque do servidor, ou o motivo de não arrancar. */
export function createAgtWorkerFromEnv(db: PrismaClient, env: Env, deps: AgtWorkerStartupDeps = {}) {
  const plan = agtWorkerPlan(env);
  if (!plan.run) return plan;
  const log = deps.log ?? ((message: string) => console.error(`[agt] ${message}`));
  const worker = createAgtSubmissionWorker(db, {
    config: plan.config,
    softwareKeys: softwareKeyProviderFromEnv(env),
    taxpayerKeys: vaultTaxpayerKeys(db, () => env.AGT_KEY_ENCRYPTION_KEY, log),
    documents: createStoredDocumentSource(),
    tenantIds: plan.tenantIds,
    fetch: deps.fetch,
    now: deps.now,
    log,
  });
  return { run: true as const, tenantIds: plan.tenantIds, worker };
}
