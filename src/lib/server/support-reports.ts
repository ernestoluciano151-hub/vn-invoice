import { ChatwootReportsError, fetchSupportIndicators, loadChatwootReportsConfig, type SupportIndicators } from "@/modules/support/reports";

/**
 * Indicadores do Chatwoot no servidor, guardados 5 minutos em memória para não pedir à API em cada página.
 * Sem configuração, diz o que falta; com erro, diz o passo e o código HTTP, nunca o token.
 */
export type SupportIndicatorsState =
  | { state: "off"; missing: string[] }
  | { state: "error"; message: string; at: string }
  | { state: "ok"; data: SupportIndicators };

const TTL_MS = 5 * 60_000;
let cached: { at: number; value: SupportIndicatorsState } | null = null;

export async function supportIndicators(now = new Date()): Promise<SupportIndicatorsState> {
  const config = loadChatwootReportsConfig(process.env);
  if (!config.ready) return { state: "off", missing: config.missing };
  if (cached && now.getTime() - cached.at < TTL_MS) return cached.value;
  let value: SupportIndicatorsState;
  try {
    value = { state: "ok", data: await fetchSupportIndicators(config, { now }) };
  } catch (error) {
    if (!(error instanceof ChatwootReportsError)) throw error;
    console.error(`[suporte] ${error.message}`);
    value = { state: "error", message: error.message, at: now.toISOString() };
  }
  cached = { at: now.getTime(), value };
  return value;
}
