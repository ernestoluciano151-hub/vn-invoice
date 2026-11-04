/**
 * Quem pode consultar um NIF no Portal do Contribuinte e quantas vezes (puro, sem I/O).
 *
 * A consulta só serve para preencher fichas: a de um cliente (criar ou alterar) e a da própria empresa
 * (configurações). Um papel que não pode escrever nenhuma delas não precisa dela (menor privilégio), e cada
 * empresa tem o seu limite, para que uma não gaste a vez das outras no limite geral do portal.
 */

export const TENANT_LOOKUPS_PER_MINUTE = 10;
const WINDOW_MS = 60 * 1000;

type Can = (resource: "customer" | "settings", action: "create" | "update") => boolean;

export function canLookupTaxpayer(can: Can): boolean {
  return can("customer", "create") || can("customer", "update") || can("settings", "update");
}

/** Janela deslizante por chave (aqui, a empresa). Em memória, por processo, como o limite geral do cliente. */
export class PerKeyRateLimit {
  private readonly hits = new Map<string, number[]>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(max: number = TENANT_LOOKUPS_PER_MINUTE, windowMs: number = WINDOW_MS, now: () => number = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Conta o pedido se couber na janela; devolve falso, sem contar, quando já chegou ao máximo. */
  take(key: string): boolean {
    const now = this.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    this.prune(now);
    return true;
  }

  /** Esquece as chaves sem pedidos recentes, para a memória não crescer com o número de empresas. */
  private prune(now: number) {
    if (this.hits.size < 1000) return;
    for (const [key, times] of this.hits) {
      if (times.every((t) => now - t >= this.windowMs)) this.hits.delete(key);
    }
  }
}
