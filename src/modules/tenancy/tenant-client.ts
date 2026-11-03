import type { PrismaClient } from "../../generated/prisma/client.ts";
import { isTenantScopedModel, scopeQueryArgs } from "./domain/tenant-scope.ts";

/**
 * Cliente Prisma preso a uma empresa: as tabelas de negócio só vêem e só gravam dados dessa empresa.
 * O código de negócio usa sempre este cliente (via `tenantDb` em src/lib/server); o cliente base fica
 * para o Better Auth e para operações da plataforma.
 */
export function scopedToTenant(client: PrismaClient, tenantId: string) {
  // Falha já, e não na primeira consulta, se a empresa vier vazia.
  scopeQueryArgs("findMany", undefined, tenantId);
  return client.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!isTenantScopedModel(model)) return query(args);
          return query(scopeQueryArgs(operation, args as Record<string, unknown>, tenantId) as typeof args);
        },
      },
    },
  });
}
