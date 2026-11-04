/**
 * Sessão da equipa (D-33): 8 horas no máximo, sem renovação, e termina depois de 30 minutos sem actividade.
 * Puro, sem I/O: o servidor guarda a última actividade na sessão e decide com estas funções.
 */
export const PLATFORM_SESSION_SECONDS = 8 * 60 * 60;
export const PLATFORM_IDLE_MS = 30 * 60 * 1000;
/** A última actividade só se escreve de minuto a minuto, para não gravar em cada pedido. */
export const ACTIVITY_WRITE_EVERY_MS = 60 * 1000;

export function isIdle(lastActivityAt: Date, now: Date): boolean {
  return now.getTime() - lastActivityAt.getTime() >= PLATFORM_IDLE_MS;
}

export function shouldRecordActivity(lastActivityAt: Date, now: Date): boolean {
  return now.getTime() - lastActivityAt.getTime() >= ACTIVITY_WRITE_EVERY_MS;
}

/** Senhas da equipa: mais longas do que as dos clientes. */
export const PLATFORM_MIN_PASSWORD = 12;
export const PLATFORM_MAX_PASSWORD = 128;
