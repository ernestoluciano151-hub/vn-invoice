// Antes dos e2e: confirma que a base é a descartável dos e2e (recriada por scripts/prepare-e2e-db.mjs,
// que o `npm run test:e2e` corre antes do Playwright). Nunca a de desenvolvimento nem a de produção.
import { assertDisposableE2eDatabase, e2eDatabaseUrl } from "./env.ts";

export default async function globalSetup() {
  const url = e2eDatabaseUrl();
  if (!url) return;
  assertDisposableE2eDatabase(url);
}
