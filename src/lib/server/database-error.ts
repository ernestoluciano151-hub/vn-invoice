/**
 * Código SQLSTATE do Postgres de um erro do Prisma (com o adaptador `pg`), sem depender da mensagem:
 * 23505 unicidade, 42501 recusa de um trigger de imutabilidade, 23514 verificação.
 */
export function databaseErrorCode(error: unknown): string | undefined {
  const e = error as {
    code?: unknown;
    meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown } } };
    cause?: { code?: unknown; originalCode?: unknown };
  };
  if (e?.code === "P2002") return "23505";
  const candidates = [e?.meta?.driverAdapterError?.cause?.originalCode, e?.cause?.originalCode, e?.meta?.code, e?.cause?.code, e?.code];
  return candidates.find((c): c is string => typeof c === "string" && /^[0-9A-Z]{5}$/.test(c));
}
