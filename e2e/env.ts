// Ambiente dos e2e: uma base própria e descartável (por omissão, a de desenvolvimento com o sufixo _e2e)
// e um servidor próprio na porta 3200, para que os testes não deixem nada na base de desenvolvimento.
// Recusa tudo o que não seja local. A base é recriada antes de cada execução (scripts/prepare-e2e-db.mjs).

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3200);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

export function e2eDatabaseUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  if (env.E2E_DATABASE_URL) return env.E2E_DATABASE_URL;
  if (!env.DATABASE_URL) return undefined;
  const url = new URL(env.DATABASE_URL);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}_e2e`;
  return url.toString();
}

/** Só uma base local com nome terminado em _e2e, nunca a de desenvolvimento nem a dos testes de integração. */
export function assertDisposableE2eDatabase(url: string, env: Record<string, string | undefined> = process.env) {
  const parsed = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || !parsed.pathname.endsWith("_e2e")) {
    throw new Error("A base dos e2e tem de ser local e ter o nome terminado em _e2e.");
  }
  if (url === env.DATABASE_URL || url === env.TEST_DATABASE_URL) {
    throw new Error("A base dos e2e não pode ser a de desenvolvimento nem a dos testes de integração.");
  }
}
