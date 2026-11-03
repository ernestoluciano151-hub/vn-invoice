/**
 * Arranque do servidor (Next.js `register`). O trabalho só do runtime Node está em
 * instrumentation-node.ts, importado só nesse runtime, como pede o guia oficial «Instrumentation».
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startNodeServer } = await import("./instrumentation-node");
    await startNodeServer();
  }
}
