/**
 * Serialização "JSON canónico" para assinatura.
 *
 * [DOC] Regras recomendadas pela AGT: sem quebras de linha, sem espaços nem
 * indentação, aspas duplas, números sem formatação adicional.
 * [AMB] A ordem das chaves não está definida (P-AGT-01). Por omissão
 * preservamos a ordem de inserção — os construtores em `payloads.ts` criam os
 * objectos exactamente na ordem dos exemplos oficiais. `sortKeys` existe para o
 * caso de a AGT confirmar ordenação lexicográfica.
 */
export type CanonicalOptions = { sortKeys?: boolean };

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export function canonicalize(value: unknown, options: CanonicalOptions = {}): string {
  return serialize(value, options, "$");
}

function serialize(value: unknown, options: CanonicalOptions, path: string): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`Número não finito em ${path}.`);
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) {
        return `[${value.map((v, i) => serialize(v, options, `${path}[${i}]`)).join(",")}]`;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError(`Só objectos simples podem ser assinados (${path}).`);
      }
      let keys = Object.keys(value as object);
      if (options.sortKeys) keys = [...keys].sort();
      const parts: string[] = [];
      for (const k of keys) {
        const v = (value as Record<string, unknown>)[k];
        if (v === undefined) throw new TypeError(`Valor indefinido em ${path}.${k}.`);
        parts.push(`${JSON.stringify(k)}:${serialize(v, options, `${path}.${k}`)}`);
      }
      return `{${parts.join(",")}}`;
    }
    default:
      throw new TypeError(`Tipo não serializável em ${path}: ${typeof value}.`);
  }
}
