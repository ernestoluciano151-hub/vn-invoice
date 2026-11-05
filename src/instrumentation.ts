import * as Sentry from "@sentry/nextjs";

/**
 * Arranque do servidor (Next.js `register`). O trabalho só do runtime Node está em
 * instrumentation-node.ts, importado só nesse runtime, como pede o guia oficial «Instrumentation».
 * O Sentry arranca primeiro (guia oficial do @sentry/nextjs), para apanhar erros do resto do arranque;
 * o DSN não é segredo e não vem dos ficheiros de segredos.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
    const { startNodeServer } = await import("./instrumentation-node");
    await startNodeServer();
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

/** Erros dos Server Components, das rotas, das acções e do proxy (sem efeito com o Sentry desligado). */
export const onRequestError = Sentry.captureRequestError;
