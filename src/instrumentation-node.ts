import { readFileSync } from "node:fs";
import { loadSecretFiles } from "./lib/server/secret-files";

/**
 * Arranque no runtime Node: lê primeiro os segredos dados por `<NOME>_FILE` (Docker secrets) e depois
 * liga o processador da fila de emails, que repete os envios falhados (doc. 05 §1). Desliga-se com
 * EMAIL_OUTBOX_WORKER=false (ex.: numa réplica extra ou nos e2e).
 */
export async function startNodeServer() {
  loadSecretFiles(process.env, (path) => readFileSync(path, "utf8"));

  if (process.env.EMAIL_OUTBOX_WORKER === "false") return;
  const { emailOutbox } = await import("./lib/server/email-outbox");
  const INTERVAL_MS = 60_000;
  const timer = setInterval(() => {
    emailOutbox.processDue().catch((error: unknown) => {
      console.error(`[email] processador da fila falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
    });
  }, INTERVAL_MS);
  timer.unref();
}
