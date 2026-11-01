/**
 * Política de consulta de estado (polling) [ARQ].
 * A AGT não publica o intervalo mínimo (P-AGT-08); os valores são
 * conservadores e configuráveis. resultCode 7 / E97 / E98 / HTTP 429 contam
 * como "abrandar".
 */
export type PollingPolicy = {
  initialDelayMs: number;
  multiplier: number;
  maxDelayMs: number;
  maxAttempts: number;
  /** Penalização extra quando a AGT indica pedido prematuro/repetitivo. */
  throttleMultiplier: number;
};

export const DEFAULT_POLLING_POLICY: PollingPolicy = {
  initialDelayMs: 60_000, // 1 min após o registo
  multiplier: 2,
  maxDelayMs: 30 * 60_000, // 30 min
  maxAttempts: 24,
  throttleMultiplier: 2,
};

export type PollSignal = "in_progress" | "throttled" | "transient_failure";

export type PollDecision =
  | { action: "schedule"; delayMs: number; attempt: number }
  | { action: "give_up"; attempt: number; reason: string };

/**
 * Calcula o próximo agendamento. `random` é injectável para testes; o jitter
 * (±20%) evita que muitos documentos consultem no mesmo instante.
 */
export function nextPoll(
  attempt: number,
  signal: PollSignal,
  policy: PollingPolicy = DEFAULT_POLLING_POLICY,
  random: () => number = Math.random,
): PollDecision {
  const next = attempt + 1;
  if (next > policy.maxAttempts) {
    return {
      action: "give_up",
      attempt,
      reason: "Limite de tentativas atingido — reconciliar com consultarFactura/listarFacturas.",
    };
  }
  let delay = policy.initialDelayMs * policy.multiplier ** attempt;
  if (signal === "throttled") delay *= policy.throttleMultiplier;
  delay = Math.min(delay, policy.maxDelayMs);
  const jitter = 1 + (random() * 0.4 - 0.2);
  return { action: "schedule", delayMs: Math.round(delay * jitter), attempt: next };
}
