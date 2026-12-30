/**
 * Registo e aviso das avarias do fornecedor de pagamentos (docs/infra/plano-alerta-pagamentos.md). Só servidor.
 *
 * A base decide quem abre, quem avisa e quem fecha (índice parcial e actualizações condicionais): duas falhas ao
 * mesmo tempo, ou dois processos, dão uma avaria e um email. Só lê o fornecedor; nenhum pagamento muda (D-06).
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import {
  alertMessage,
  closesQuietly,
  dueAlert,
  incidentKind,
  probeDue,
  providerFailure,
  recoveredMessage,
  type AlertMessage,
  type ClosedBy,
  type IncidentKind,
  type ProviderFailure,
} from "./domain/incident.ts";

export type IncidentDeps = {
  /** Nome do fornecedor (`PaymentProvider.name`). */
  provider: string;
  /** Envia o aviso à equipa. Se falhar, o aviso volta a ficar por enviar. */
  notify: (message: AlertMessage) => Promise<unknown>;
};

type Row = {
  id: string;
  kind: string;
  step: string | null;
  statusCode: number | null;
  startedAt: Date;
  lastFailureAt: Date;
  lastAlertAt: Date | null;
};

const view = (row: Row) => ({ ...row, kind: row.kind as IncidentKind, failure: { step: row.step, status: row.statusCode } });

/** As avarias abertas, a mais antiga primeiro. */
export async function openIncidents(db: PrismaClient, provider: string) {
  const rows = await db.paymentProviderIncident.findMany({ where: { provider, closedAt: null }, orderBy: { startedAt: "asc" } });
  return rows.map(view);
}

async function alertDue(db: PrismaClient, deps: IncidentDeps, now: Date): Promise<number> {
  let sent = 0;
  for (const incident of await openIncidents(db, deps.provider)) {
    const which = dueAlert(incident, now);
    if (!which) continue;
    // Só quem muda a data do último aviso é que envia.
    const claimed = await db.paymentProviderIncident.updateMany({ where: { id: incident.id, closedAt: null, lastAlertAt: incident.lastAlertAt }, data: { lastAlertAt: now } });
    if (claimed.count !== 1) continue;
    try {
      await deps.notify(alertMessage(which, incident));
      sent += 1;
    } catch (error) {
      await db.paymentProviderIncident.updateMany({ where: { id: incident.id, lastAlertAt: now }, data: { lastAlertAt: incident.lastAlertAt } });
      throw error;
    }
  }
  return sent;
}

/** Abre a avaria (ou conta mais uma falha na que está aberta) e envia o aviso que faltar. */
export async function reportFailure(db: PrismaClient, deps: IncidentDeps, kind: IncidentKind, failure: ProviderFailure, now: Date, startedAt = now): Promise<number> {
  const created = await db.paymentProviderIncident.createMany({
    data: [{ provider: deps.provider, kind, step: failure.step, statusCode: failure.status, startedAt, lastFailureAt: now }],
    skipDuplicates: true,
  });
  if (created.count === 0) {
    await db.paymentProviderIncident.updateMany({
      where: { provider: deps.provider, kind, closedAt: null },
      data: { failures: { increment: 1 }, lastFailureAt: now, step: failure.step, statusCode: failure.status },
    });
  }
  return alertDue(db, deps, now);
}

/**
 * Fecha as avarias abertas destes tipos. Só há email se a equipa tinha sido avisada, se há prova de que passou e
 * se não fica outra avaria aberta (o acesso pode voltar com a criação de referências ainda a falhar).
 */
export async function closeIncidents(db: PrismaClient, deps: IncidentDeps, kinds: readonly IncidentKind[], closedBy: ClosedBy, now: Date): Promise<number> {
  let closed = 0;
  let recovered: { startedAt: Date } | null = null;
  for (const incident of await openIncidents(db, deps.provider)) {
    if (!kinds.includes(incident.kind)) continue;
    const done = await db.paymentProviderIncident.updateMany({ where: { id: incident.id, closedAt: null }, data: { closedAt: now, closedBy } });
    if (done.count !== 1) continue;
    closed += 1;
    if (incident.lastAlertAt && closedBy !== "quiet") recovered ??= incident;
  }
  if (recovered && (await openIncidents(db, deps.provider)).length === 0) await deps.notify(recoveredMessage(recovered, now));
  return closed;
}

/** Falha ao gerar a referência de um cliente: avisa logo. Devolve se a falha era do fornecedor. */
export async function reportReferenceError(db: PrismaClient, deps: IncidentDeps, error: unknown, now = new Date()): Promise<boolean> {
  const failure = providerFailure(error);
  if (!failure) return false;
  await reportFailure(db, deps, incidentKind(failure), failure, now);
  return true;
}

/** Saiu uma referência: prova que o acesso e a criação funcionam. */
export async function reportReferenceCreated(db: PrismaClient, deps: IncidentDeps, now = new Date()): Promise<number> {
  return closeIncidents(db, deps, ["access", "reference"], "reference", now);
}

/**
 * Vigia do acesso ao fornecedor. `tick` corre de 5 em 5 minutos e decide se é hora de testar: de hora a hora, ou
 * de 10 em 10 minutos depois de uma falha. A primeira falha fica em memória; só a segunda seguida abre a avaria.
 */
export function createAccessMonitor(db: PrismaClient, checkAccess: () => Promise<void>, deps: IncidentDeps) {
  let lastProbeAt: Date | null = null;
  let firstFailureAt: Date | null = null;

  return {
    async tick(now = new Date()): Promise<"idle" | "ok" | "suspect" | "down"> {
      const open = await openIncidents(db, deps.provider);
      const quiet = open.filter((i) => closesQuietly(i, now));
      if (quiet.length) await closeIncidents(db, deps, ["reference"], "quiet", now);
      const accessOpen = open.some((i) => i.kind === "access");

      if (!probeDue(now, lastProbeAt, accessOpen || firstFailureAt !== null)) {
        await alertDue(db, deps, now);
        return "idle";
      }
      lastProbeAt = now;
      let failure: ProviderFailure;
      try {
        await checkAccess();
        firstFailureAt = null;
        if (accessOpen) await closeIncidents(db, deps, ["access"], "probe", now);
        await alertDue(db, deps, now);
        return "ok";
      } catch (error) {
        const known = providerFailure(error);
        if (!known) throw error; // erro nosso (base de dados): não é uma avaria do fornecedor
        failure = known;
      }
      if (!accessOpen && !firstFailureAt) {
        firstFailureAt = now;
        await alertDue(db, deps, now);
        return "suspect";
      }
      await reportFailure(db, deps, "access", failure, now, firstFailureAt ?? now);
      firstFailureAt = null;
      return "down";
    },
  };
}
