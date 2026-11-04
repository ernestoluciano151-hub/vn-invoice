import { prisma } from "@/lib/server/prisma";

/**
 * Pedidos de eliminação de conta no backoffice (doc. 03 §3.1, Fase 6.4). Só leitura e notas internas: nada aqui
 * apaga dados. A eliminação em si espera pelos prazos de conservação (J-04) e por um procedimento aprovado.
 */
export const DELETION_FILTERS = ["pending", "cancelled", "all"] as const;
export type DeletionFilter = (typeof DELETION_FILTERS)[number];
export const isDeletionFilter = (value: unknown): value is DeletionFilter => typeof value === "string" && (DELETION_FILTERS as readonly string[]).includes(value);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function peopleNames(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { name: string; email: string }>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } });
  return new Map(users.map((u) => [u.id, { name: u.name, email: u.email }]));
}

export async function listDeletionRequests(filter: DeletionFilter) {
  const rows = await prisma.accountDeletionRequest.findMany({
    where: filter === "all" ? {} : { status: filter },
    orderBy: { createdAt: filter === "pending" ? "asc" : "desc" },
    take: 100,
    select: { id: true, tenantId: true, requestedBy: true, reason: true, status: true, createdAt: true, closedAt: true, tenant: { select: { name: true } } },
  });
  const people = await peopleNames(rows.map((r) => r.requestedBy));
  const notes = await prisma.platformNote.groupBy({ by: ["targetId"], where: { targetType: "deletion_request", targetId: { in: rows.map((r) => r.id) } }, _count: { _all: true } });
  const noteCount = new Map(notes.map((n) => [n.targetId, n._count._all]));
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenantId,
    tenantName: r.tenant.name,
    requestedBy: people.get(r.requestedBy)?.name ?? "Pessoa removida",
    hasReason: Boolean(r.reason),
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    closedAt: r.closedAt?.toISOString() ?? null,
    notes: noteCount.get(r.id) ?? 0,
  }));
}

export async function deletionRequestFile(id: string) {
  if (!UUID.test(id)) return null;
  const request = await prisma.accountDeletionRequest.findUnique({
    where: { id },
    select: {
      id: true,
      tenantId: true,
      requestedBy: true,
      reason: true,
      status: true,
      createdAt: true,
      closedAt: true,
      closedBy: true,
      tenant: { select: { name: true, subscription: { select: { status: true } } } },
    },
  });
  if (!request) return null;
  const [people, notes, others] = await Promise.all([
    peopleNames([request.requestedBy, ...(request.closedBy ? [request.closedBy] : [])]),
    prisma.platformNote.findMany({ where: { targetType: "deletion_request", targetId: id }, orderBy: { createdAt: "desc" }, select: { id: true, body: true, createdAt: true, authorId: true } }),
    prisma.accountDeletionRequest.count({ where: { tenantId: request.tenantId, id: { not: id } } }),
  ]);
  const authors = new Map(
    (await prisma.platformUser.findMany({ where: { id: { in: [...new Set(notes.map((n) => n.authorId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );
  const requester = people.get(request.requestedBy);
  return {
    id: request.id,
    tenantId: request.tenantId,
    tenantName: request.tenant.name,
    subscriptionStatus: request.tenant.subscription?.status ?? null,
    requestedBy: requester ? `${requester.name} (${requester.email})` : "Pessoa removida",
    reason: request.reason,
    status: request.status,
    createdAt: request.createdAt.toISOString(),
    closedAt: request.closedAt?.toISOString() ?? null,
    closedBy: request.closedBy ? people.get(request.closedBy)?.name ?? "Pessoa removida" : null,
    otherRequests: others,
    notes: notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt.toISOString(), author: authors.get(n.authorId) ?? "Conta da equipa" })),
  };
}
