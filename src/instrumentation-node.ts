import { readFileSync } from "node:fs";
import { loadSecretFiles } from "./lib/server/secret-files";

/**
 * Arranque no runtime Node: lê primeiro os segredos dados por `<NOME>_FILE` (Docker secrets) e depois
 * liga o processador da fila de emails, que repete os envios falhados (doc. 05 §1), e o das notificações
 * push (doc. 05 §11). Desligam-se com EMAIL_OUTBOX_WORKER=false (ex.: numa réplica extra ou nos e2e).
 */
export async function startNodeServer() {
  loadSecretFiles(process.env, (path) => readFileSync(path, "utf8"));

  // Os mesmos processadores de fundo servem os emails e as notificações push; os e2e desligam ambos.
  if (process.env.EMAIL_OUTBOX_WORKER === "false") return;
  await startPushScheduler();
  const { emailOutbox } = await import("./lib/server/email-outbox");
  const INTERVAL_MS = 60_000;
  const timer = setInterval(() => {
    emailOutbox.processDue().catch((error: unknown) => {
      console.error(`[email] processador da fila falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
    });
  }, INTERVAL_MS);
  timer.unref();
}

/** Notificações push (doc. 05 §11): uma volta de 10 em 10 minutos, só com PUSH_ENABLED=true. */
async function startPushScheduler() {
  const { pushScheduler } = await import("./lib/server/push");
  if (!pushScheduler) return;
  const INTERVAL_MS = 10 * 60_000;
  const timer = setInterval(() => {
    pushScheduler.tick().catch((error: unknown) => {
      console.error(`[push] volta falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
    });
  }, INTERVAL_MS);
  timer.unref();
}
