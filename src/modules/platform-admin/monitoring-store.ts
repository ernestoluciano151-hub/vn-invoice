import { prisma } from "@/lib/server/prisma";
import { easyPayConfig, paymentChannels } from "@/lib/server/payments";
import { failureLabel, incidentSentence, type IncidentKind, type ProviderFailure } from "@/modules/payments/domain/incident";
import { loadAgtConfig } from "@/modules/agt/config/environments";
import { loadEmailConfig } from "@/modules/communications/email/sender";
import { loadMarketingConfig } from "@/modules/communications/marketing/config";
import { marketingSyncOverview } from "@/modules/communications/marketing/sync-store";
import { loadPushConfig } from "@/modules/communications/push/config";
import { loadTurnstileConfig } from "@/modules/identity/turnstile-config";
import { loadChatwootConfig } from "@/modules/support/config";
import { loadChatwootReportsConfig } from "@/modules/support/reports";

/**
 * Monitorização do backoffice (doc. 03 §3.6, Fase 6.5). Só contagens e estados: nunca endereços de email,
 * conteúdo de documentos, chaves ou valores de configuração. Os serviços mostram o estado real lido da
 * configuração do servidor; nada é simulado. Sem registo de execução das tarefas de fundo, a página diz isso.
 */
export type ServiceState = { name: string; state: "on" | "off" | "invalid" | "planned"; detail: string };

function safe<T>(read: () => T): T | "invalid" {
  try {
    return read();
  } catch {
    return "invalid";
  }
}

/** Avaria aberta nos pagamentos, lida da base (docs/infra/plano-alerta-pagamentos.md). */
export type PaymentIncident = { kind: IncidentKind; failure: ProviderFailure; startedAt: Date } | null;

export function servicesState(env: Record<string, string | undefined> = process.env, paymentIncident: PaymentIncident = null): ServiceState[] {
  const email = loadEmailConfig(env);
  const turnstile = safe(() => loadTurnstileConfig(env));
  const chatwoot = safe(() => loadChatwootConfig(env));
  const chatwootReports = loadChatwootReportsConfig(env);
  const push = safe(() => loadPushConfig(env));
  const brevo = safe(() => loadMarketingConfig(env));
  const agt = safe(() => loadAgtConfig(env));
  const easyPay = easyPayConfig();
  const workers = env.EMAIL_OUTBOX_WORKER !== "false";

  return [
    "apiKey" in email
      ? { name: "Email (Resend)", state: "on", detail: "Configurado. Os envios saem pela fila." }
      : { name: "Email (Resend)", state: "off", detail: `Falta: ${email.missing.join(", ")}. Os emails ficam na fila.` },
    paymentChannels().reference && paymentIncident
      ? { name: "EasyPay (referências)", state: "invalid", detail: `${incidentSentence(paymentIncident.kind, paymentIncident.failure, paymentIncident.startedAt)} Erro: ${failureLabel(paymentIncident.failure)}.` }
      : paymentChannels().reference
      ? { name: "EasyPay (referências)", state: "on", detail: `Ambiente ${easyPay?.environment ?? "?"}. O widget continua em espera.` }
      : { name: "EasyPay (referências)", state: easyPay ? "off" : "invalid", detail: easyPay ? "Faltam credenciais. Ninguém consegue pagar." : "Configuração inválida. Pagamentos desligados." },
    turnstile === "invalid"
      ? { name: "Cloudflare Turnstile", state: "invalid", detail: "Configuração inválida." }
      : { name: "Cloudflare Turnstile", state: turnstile.enabled ? "on" : "off", detail: turnstile.enabled ? (turnstile.testKeys ? "Ligado com as chaves de teste." : "Ligado.") : "Desligado. Os formulários ficam só com o limite de pedidos." },
    chatwoot === "invalid"
      ? { name: "Chatwoot (apoio)", state: "invalid", detail: "Configuração inválida." }
      : { name: "Chatwoot (apoio)", state: chatwoot.enabled ? "on" : "off", detail: chatwoot.enabled ? "Ligado." : "Desligado. A página de ajuda mostra os outros contactos." },
    chatwootReports.ready
      ? { name: "Relatórios do Chatwoot", state: "on", detail: "Configurados. Os indicadores aparecem na página Suporte." }
      : { name: "Relatórios do Chatwoot", state: "off", detail: `Por configurar: falta ${chatwootReports.missing.join(", ")}.` },
    push === "invalid"
      ? { name: "Notificações push", state: "invalid", detail: "Configuração inválida." }
      : { name: "Notificações push", state: push.enabled ? "on" : "off", detail: push.enabled ? "Ligadas." : "Desligadas." },
    brevo === "invalid"
      ? { name: "Brevo (comercial)", state: "invalid", detail: "Configuração inválida. Nada sai para a Brevo." }
      : brevo.enabled
        ? { name: "Brevo (comercial)", state: "on", detail: "Ligada. Só entram contactos com o consentimento comercial em vigor." }
        : { name: "Brevo (comercial)", state: "off", detail: "Desligada. As mudanças esperam na fila e nada sai para a Brevo." },
    agt === "invalid"
      ? { name: "AGT (facturação electrónica)", state: "invalid", detail: "Configuração inválida." }
      : { name: "AGT (facturação electrónica)", state: agt.environment === "disabled" ? "off" : "on", detail: `Ambiente: ${agt.environment}. O software não está certificado nem homologado.` },
    { name: "Tarefas de fundo", state: workers ? "on" : "off", detail: workers ? "Fila de email, subscrições, reconsulta e conciliação de pagamentos e push correm neste processo." : "Desligadas neste processo (EMAIL_OUTBOX_WORKER=false)." },
    { name: "Sentry e Umami", state: "planned", detail: "Ainda não instalados. Chegam na Fase 8." },
  ];
}

const HOUR = 60 * 60 * 1000;

export async function monitoringView(now = new Date()) {
  const dayAgo = new Date(now.getTime() - 24 * HOUR);
  const weekAgo = new Date(now.getTime() - 7 * 24 * HOUR);
  const monthAgo = new Date(now.getTime() - 30 * 24 * HOUR);

  const [outbox, oldestPending, failedToday, attempts, eventsToday, lastEvent, subscriptions, companies, newCompanies, documents, activeUsers, staffFailures, lastNotice] = await Promise.all([
    prisma.emailOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.emailOutbox.findFirst({ where: { status: { in: ["pending", "sending"] } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.emailOutbox.groupBy({ by: ["kind"], where: { status: "failed", createdAt: { gte: dayAgo } }, _count: { _all: true } }),
    prisma.paymentAttempt.groupBy({ by: ["status"], where: { createdAt: { gte: monthAgo } }, _count: { _all: true } }),
    prisma.paymentEvent.count({ where: { receivedAt: { gte: dayAgo } } }),
    prisma.paymentEvent.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    prisma.subscription.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.organization.count(),
    prisma.organization.count({ where: { createdAt: { gte: monthAgo } } }),
    prisma.document.count({ where: { issuedAt: { gte: monthAgo } } }),
    prisma.session.groupBy({ by: ["userId"], where: { updatedAt: { gte: dayAgo } } }).then((rows) => rows.length),
    prisma.platformAuditLog.count({ where: { action: { in: ["platform.sign_in_failed", "platform.two_factor_failed"] }, occurredAt: { gte: dayAgo } } }),
    prisma.subscriptionNotice.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  const pendingPayments = await prisma.paymentAttempt.count({ where: { status: "pending" } });
  const discrepancies = await prisma.paymentAttempt.count({ where: { status: "discrepancy" } });
  const paidWeek = await prisma.paymentAttempt.count({ where: { status: "paid", closedAt: { gte: weekAgo } } });

  const byStatus = (rows: { status: string; _count: { _all: number } }[]) => Object.fromEntries(rows.map((r) => [r.status, r._count._all]));

  return {
    email: {
      byStatus: byStatus(outbox),
      oldestPendingMinutes: oldestPending ? Math.floor((now.getTime() - oldestPending.createdAt.getTime()) / 60000) : null,
      failedToday: failedToday.map((r) => ({ kind: r.kind, count: r._count._all })),
    },
    payments: {
      pending: pendingPayments,
      discrepancies,
      paidWeek,
      lastMonth: byStatus(attempts),
      webhooksToday: eventsToday,
      lastWebhookAt: lastEvent?.receivedAt.toISOString() ?? null,
    },
    business: {
      companies,
      newCompanies,
      subscriptions: byStatus(subscriptions),
      documentsMonth: documents,
      activeUsersToday: activeUsers,
    },
    security: { staffFailuresToday: staffFailures },
    marketing: await marketingSyncOverview(prisma, now),
    lastSubscriptionNoticeAt: lastNotice?.createdAt.toISOString() ?? null,
  };
}
