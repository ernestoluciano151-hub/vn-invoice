/**
 * Segunda barreira do isolamento (docs/consolidacao/01 §5): toda a consulta a uma tabela de negócio
 * leva a empresa activa. Puro: reescreve os argumentos de uma operação Prisma ou recusa-a.
 */

/** Modelos com `tenantId`. Cada tabela de negócio nova entra aqui e na suite de acesso cruzado. */
export const TENANT_SCOPED_MODELS = [
  "AuditLog",
  "AgtDocumentCheck",
  "AgtDocumentListCheck",
  "AgtTaxpayerCredential",
  "AgtSeries",
  "AgtSeriesRequest",
  "AgtSubmission",
  "AgtSubmissionDocument",
  "AgtSubmissionEvent",
  "AgtSubmissionRelease",
  "AccountDeletionRequest",
  "CompanyFiscalChange",
  "CompanyProfile",
  "Customer",
  "CatalogItem",
  "Document",
  "DeletedDraft",
  "DocumentPdf",
  "PaymentAttempt",
  "Subscription",
  "SubscriptionContract",
  "SubscriptionOrder",
  "UsageCounter",
] as const;

export function isTenantScopedModel(model: string | undefined): boolean {
  return Boolean(model) && (TENANT_SCOPED_MODELS as readonly string[]).includes(model as string);
}

export class TenantScopeError extends Error {
  override name = "TenantScopeError";
}

type Args = Record<string, unknown> | undefined;
type Data = Record<string, unknown>;

const WHERE_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);
const CREATE_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn"]);

function assertTenantId(tenantId: string) {
  if (typeof tenantId !== "string" || tenantId.trim() === "") throw new TenantScopeError("Empresa activa em falta.");
}

/** Um valor de tenantId vindo do código tem de ser exactamente a empresa activa. */
function checkExplicit(value: unknown, tenantId: string, where: string) {
  if (value === undefined) return;
  if (value !== tenantId) throw new TenantScopeError(`${where}: tenantId diferente da empresa activa.`);
}

function scopeWhere(where: unknown, tenantId: string): Data {
  const current = (where ?? {}) as Data;
  checkExplicit(current.tenantId, tenantId, "where");
  return { ...current, tenantId };
}

function scopeCreateData(data: unknown, tenantId: string): Data {
  const current = (data ?? {}) as Data;
  checkExplicit(current.tenantId, tenantId, "data");
  return { ...current, tenantId };
}

/** Nas alterações, o tenantId nunca muda. */
function checkUpdateData(data: unknown, tenantId: string) {
  if (data && typeof data === "object") checkExplicit((data as Data).tenantId, tenantId, "data");
}

export function scopeQueryArgs(operation: string, args: Args, tenantId: string): Data {
  assertTenantId(tenantId);
  const input: Data = { ...(args ?? {}) };

  if (CREATE_OPERATIONS.has(operation)) {
    input.data = Array.isArray(input.data)
      ? input.data.map((row) => scopeCreateData(row, tenantId))
      : scopeCreateData(input.data, tenantId);
    return input;
  }

  if (!WHERE_OPERATIONS.has(operation)) {
    // Operações desconhecidas (ou SQL directo) não passam sem revisão.
    throw new TenantScopeError(`Operação «${operation}» sem regra de isolamento.`);
  }

  input.where = scopeWhere(input.where, tenantId);
  if (operation === "upsert") {
    input.create = scopeCreateData(input.create, tenantId);
    checkUpdateData(input.update, tenantId);
  } else if (operation.startsWith("update")) {
    checkUpdateData(input.data, tenantId);
  }
  return input;
}
