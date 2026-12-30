import { readFileSync } from "node:fs";
import { loadSecretFiles } from "./lib/server/secret-files";
import { loadMarketingConfig } from "./modules/communications/marketing/config";

/**
 * Arranque no runtime Node: lê primeiro os segredos dados por `<NOME>_FILE` (Docker secrets) e depois
 * liga o processador da fila de emails, que repete os envios falhados (doc. 05 §1), e o das notificações
 * push (doc. 05 §11), a tarefa das subscrições (doc. 04 §5 e §6), a reconsulta dos pagamentos, a conciliação diária e a vigia da EasyPay (doc. 05 §9)
 * e, só com a Brevo ligada, a fila da Brevo (docs/brevo.md B1). Só com AGT_WORKER_ENABLED=true e em homologação, a tarefa de
 * submissão à AGT (docs/agt/plano-homologacao.md). Desligam-se com EMAIL_OUTBOX_WORKER=false (ex.: numa réplica extra ou nos e2e).
 */
export async function startNodeServer() {
  loadSecretFiles(process.env, (path) => readFileSync(path, "utf8"));
  // Brevo (docs/brevo.md B1): ligada e incompleta, o servidor não arranca; desligada, nada é exigido.
  const marketing = loadMarketingConfig(process.env);

  // Os mesmos processadores de fundo servem os emails e as notificações push; os e2e desligam ambos.
  if (process.env.EMAIL_OUTBOX_WORKER === "false") return;
  await startPushScheduler();
  await startSubscriptionScheduler();
  await startPaymentReconsult();
  await startPaymentReconciliation();
  await startPaymentAccessMonitor();
  if (marketing.enabled) await startMarketingSync();
  await startAgtWorker();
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

/** Subscrições (doc. 04 §5 e §6): transições por data e avisos do trial, de 10 em 10 minutos e logo no arranque. */
async function startSubscriptionScheduler() {
  const { subscriptionScheduler } = await import("./lib/server/subscriptions");
  const INTERVAL_MS = 10 * 60_000;
  const run = () =>
    subscriptionScheduler.tick().catch((error: unknown) => {
      console.error(`[subscrições] volta falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
    });
  void run();
  const timer = setInterval(run, INTERVAL_MS);
  timer.unref();
}

/**
 * Pagamentos EasyPay (doc. 05 §9, regra 4): reconsulta das tentativas por pagar de 5 em 5 minutos, para não
 * depender só do webhook. Sem a API configurada não faz nada.
 */
async function startPaymentReconsult() {
  const { reconsultPayments } = await import("./lib/server/payments");
  const { paymentErrorSummary } = await import("./modules/payments/domain/error-summary");
  const INTERVAL_MS = 5 * 60_000;
  const run = () =>
    reconsultPayments().catch((error: unknown) => {
      console.error(`[pagamentos] reconsulta falhou: ${paymentErrorSummary(error)}`);
    });
  const timer = setInterval(run, INTERVAL_MS);
  timer.unref();
}

/**
 * Conciliação diária com a EasyPay (doc. 05 §9, regra 5): de hora a hora vê se a volta do dia já correu; corre
 * uma vez por dia, a partir das 6h de Luanda. Sem a API configurada não faz nada.
 */
async function startPaymentReconciliation() {
  const { reconcilePayments } = await import("./lib/server/payments");
  const { paymentErrorSummary } = await import("./modules/payments/domain/error-summary");
  const INTERVAL_MS = 60 * 60_000;
  const run = () =>
    reconcilePayments().catch((error: unknown) => {
      console.error(`[pagamentos] conciliação falhou: ${paymentErrorSummary(error)}`);
    });
  const timer = setInterval(run, INTERVAL_MS);
  timer.unref();
}

/**
 * Vigia da EasyPay (docs/infra/plano-alerta-pagamentos.md): de 5 em 5 minutos vê se é hora de testar o acesso (de
 * hora a hora, ou de 10 em 10 minutos depois de uma falha) e se falta avisar a equipa. Só consulta.
 */
async function startPaymentAccessMonitor() {
  const { createPaymentAccessMonitor } = await import("./lib/server/payments");
  const { paymentErrorSummary } = await import("./modules/payments/domain/error-summary");
  const monitor = createPaymentAccessMonitor();
  if (!monitor) return;
  const INTERVAL_MS = 5 * 60_000;
  const timer = setInterval(() => {
    monitor.tick().catch((error: unknown) => {
      console.error(`[pagamentos] vigia da EasyPay falhou: ${paymentErrorSummary(error)}`);
    });
  }, INTERVAL_MS);
  timer.unref();
}

/**
 * Fila da Brevo (docs/brevo.md B1): de minuto a minuto, só com BREVO_ENABLED=true. Desligada, este processador
 * nem arranca e nada sai para a rede.
 */
async function startMarketingSync() {
  const { marketingSync } = await import("./lib/server/marketing");
  const INTERVAL_MS = 60_000;
  const timer = setInterval(() => {
    marketingSync()
      .processDue()
      .catch((error: unknown) => {
        console.error(`[brevo] processador da fila falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
      });
  }, INTERVAL_MS);
  timer.unref();
}

/**
 * Tarefa de submissão à AGT (F2, F3 e reconciliação do F8, docs/agt/plano-homologacao.md): só em homologação, com
 * AGT_WORKER_ENABLED=true, para as empresas do ensaio e com a chave de cada uma tirada do cofre (F6). Uma volta de
 * minuto a minuto (pedidos novos, envios e consultas de estado que já chegaram à hora) e a reconciliação de hora a
 * hora (cada documento é consultado no máximo uma vez por dia). Em produção nem nasce.
 */
async function startAgtWorker() {
  const { createAgtWorkerFromEnv, oneAtATime, throttledLog } = await import("./modules/agt/submission/worker-startup");
  const log = throttledLog((message) => console.error(`[agt] ${message}`), 60 * 60_000);
  const { prisma } = await import("./lib/server/prisma");
  let started: ReturnType<typeof createAgtWorkerFromEnv>;
  try {
    started = createAgtWorkerFromEnv(prisma, process.env, { log });
  } catch (error) {
    // A tarefa não impede o resto do servidor de arrancar.
    console.error(`[agt] a tarefa de submissão não arrancou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
    return;
  }
  if (!started.run) {
    if (started.reason) console.error(`[agt] a tarefa de submissão não arrancou: ${started.reason}`);
    return;
  }
  const { worker } = started;
  console.error(`[agt] tarefa de submissão em homologação para ${started.tenantIds.length} empresa(s) do ensaio`);
  const failed = (what: string) => (error: unknown) => log(`${what} falhou: ${error instanceof Error ? error.name : "erro desconhecido"}`);
  const tick = oneAtATime(() => worker.tick());
  // Consulta dos documentos por resolver e, depois, a lista dos dias já assentes (F8); cada uma no máximo 1 vez por dia.
  const reconcile = oneAtATime(async () => {
    await worker.reconcile();
    await worker.reconcileLists();
  });
  const tickTimer = setInterval(() => void tick().catch(failed("volta da tarefa")), 60_000);
  const reconcileTimer = setInterval(() => void reconcile().catch(failed("reconciliação")), 60 * 60_000);
  tickTimer.unref();
  reconcileTimer.unref();
}
