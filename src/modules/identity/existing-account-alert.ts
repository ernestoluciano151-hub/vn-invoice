/**
 * Alerta ao dono de uma conta quando alguém tenta abrir outra com o seu email ou com o NIF da sua empresa
 * (D-26, aprovado pelo responsável a 04/11/2026). Só servidor.
 *
 * - Vai só para contas com o email confirmado: o email nunca vai para quem tentou.
 *   - Email repetido: a pessoa com esse email.
 *   - NIF repetido: os proprietários da empresa com esse NIF, ou quem o indicou no registo e ainda vai criar
 *     a empresa.
 * - No máximo um alerta por conta a cada 24 horas, para ninguém usar o registo para encher a caixa de outra
 *   pessoa. Cada alerta fica na auditoria, que serve também de contador.
 * - O texto diz que nada foi criado, que está tudo bem se foi a própria pessoa e, se não foi, para mudar a
 *   senha e activar a verificação em dois passos (quando ainda não está activa).
 */
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { existingAccountAttemptEmail } from "../communications/email/templates.ts";
import type { EmailMessage } from "../communications/email/sender.ts";
import { normalizeCompanyTaxId } from "../company/domain/tax-id.ts";

export const EXISTING_ACCOUNT_ALERT_ACTION = "auth.existing_account_alert" as const;
export const ALERT_INTERVAL_MS = 24 * 60 * 60_000;

export type ExistingAccountAttempt = { reason: "email"; email: string } | { reason: "tax_id"; taxId: string };

type Recipient = { id: string; name: string; email: string; twoFactorEnabled: boolean };

export type AlertDeps = {
  db: PrismaClient;
  enqueue: (message: EmailMessage) => Promise<unknown>;
  audit: (entry: { action: typeof EXISTING_ACCOUNT_ALERT_ACTION; actorId: null; targetType: "user"; targetId: string; metadata: { reason: string } }) => Promise<void>;
  /** Endereço da aplicação, sem barra no fim. */
  baseUrl: string;
  now?: () => Date;
};

const RECIPIENT = { id: true, name: true, email: true, twoFactorEnabled: true } as const;

function luandaTime(date: Date): string {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: "Africa/Luanda", dateStyle: "long", timeStyle: "short" }).format(date);
}

async function recipientsFor(db: PrismaClient, attempt: ExistingAccountAttempt): Promise<Recipient[]> {
  if (attempt.reason === "email") {
    const email = attempt.email.trim();
    if (!email) return [];
    const user = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, emailVerified: true }, select: RECIPIENT });
    return user ? [{ ...user, twoFactorEnabled: Boolean(user.twoFactorEnabled) }] : [];
  }
  const taxId = normalizeCompanyTaxId(attempt.taxId);
  if (!taxId) return [];
  const company = await db.companyProfile.findUnique({ where: { taxId }, select: { tenantId: true } });
  const users = company
    ? (await db.member.findMany({ where: { organizationId: company.tenantId, role: "owner", user: { emailVerified: true } }, select: { user: { select: RECIPIENT } } })).map((m) => m.user)
    : await db.user.findMany({ where: { signupTaxId: taxId, emailVerified: true }, select: RECIPIENT, take: 3 });
  return users.map((u) => ({ ...u, twoFactorEnabled: Boolean(u.twoFactorEnabled) }));
}

/** Avisa o dono da conta que já existe. Devolve quantos alertas saíram (0 dentro das 24 horas). */
export async function alertExistingAccount(deps: AlertDeps, attempt: ExistingAccountAttempt): Promise<number> {
  const now = deps.now?.() ?? new Date();
  let sent = 0;
  for (const person of await recipientsFor(deps.db, attempt)) {
    const recent = await deps.db.auditLog.findFirst({
      where: { action: EXISTING_ACCOUNT_ALERT_ACTION, targetId: person.id, occurredAt: { gt: new Date(now.getTime() - ALERT_INTERVAL_MS) } },
      select: { id: true },
    });
    if (recent) continue;
    await deps.audit({ action: EXISTING_ACCOUNT_ALERT_ACTION, actorId: null, targetType: "user", targetId: person.id, metadata: { reason: attempt.reason } });
    await deps.enqueue({
      to: person.email,
      ...existingAccountAttemptEmail({
        name: person.name,
        reason: attempt.reason,
        when: luandaTime(now),
        twoFactorEnabled: person.twoFactorEnabled,
        accountUrl: `${deps.baseUrl}/entrar?voltar=/app/conta`,
      }),
    });
    sent++;
  }
  return sent;
}
