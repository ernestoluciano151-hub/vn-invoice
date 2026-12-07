/**
 * Quando é que uma empresa pode emitir documentos fiscais com número da AGT (F4 parte 2, D-41). Puro.
 *
 * Decisões do responsável (07/12/2026): a emissão só abre em homologação, antes da certificação, no Mac do
 * responsável e só para as empresas do ensaio (`AGT_TRIAL_TENANT_IDS`, separadas por vírgulas). Em tudo o
 * resto, incluindo a produção (`AGT_ENVIRONMENT=disabled`), continua `FISCAL_ISSUE_BLOCKED`.
 *
 * O `mock` não abre a emissão: uma série só existe com a resposta real da AGT e nunca se inventa uma.
 * Um servidor com `NODE_ENV=production` também não, mesmo que alguém configure homologação por engano.
 */
import { loadAgtConfig } from "../config/environments.ts";

export type AgtIssueEnvironment = "homologation";

type Env = Record<string, string | undefined>;

export function trialTenantIds(env: Env): string[] {
  return (env.AGT_TRIAL_TENANT_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/** Ambiente em que a empresa emite com número da AGT, ou nulo (emissão fiscal bloqueada, como hoje). */
export function agtIssueEnvironment(env: Env, tenantId: string): AgtIssueEnvironment | null {
  if (env.NODE_ENV === "production") return null;
  let environment: string;
  try {
    environment = loadAgtConfig(env).environment;
  } catch {
    // Configuração inválida: fica bloqueado (o erro já aparece noutros pontos, sem segredos).
    return null;
  }
  if (environment !== "homologation") return null;
  return trialTenantIds(env).includes(tenantId) ? "homologation" : null;
}
