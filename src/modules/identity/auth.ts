import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getIP, getSessionFromCtx, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { captcha } from "better-auth/plugins/captcha";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
import { prisma } from "@/lib/server/prisma";
import { hashIdentifier, hashIp, type AuditEntry } from "@/modules/audit/domain/audit-entry";
import { auditHashKey, recordAudit } from "@/modules/audit/recorder";
import { ac, roles } from "@/modules/authorization/access";
import { isInvitableRole } from "@/modules/authorization/domain/permissions";
import { canInviteAnother, SEAT_LIMIT_REACHED } from "@/modules/tenancy/domain/seats";
import { seatLimit, seatUsage } from "@/modules/tenancy/seats";
import { closedReason } from "@/modules/subscriptions/domain/entitlements";
import { SUBSCRIPTION_PAUSED } from "@/modules/subscriptions/domain/messages";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./messages";
import { claimTrialTaxId, ensureSubscription, loadEntitlements } from "@/modules/subscriptions/store";
import { EMPTY_COMPANY } from "@/modules/company/domain/company-form";
import { checkSignUp, invitationFor, SIGN_UP_CODES, taxIdHasAccount } from "./sign-up-guard";
import { alertExistingAccount, type ExistingAccountAttempt } from "./existing-account-alert";
import { emailOutbox } from "@/lib/server/email-outbox";
import { enqueueConsentSync, enqueueSubscriptionExpired, enqueueTrialStarted } from "@/lib/server/marketing";
import type { EmailKind } from "@/modules/communications/email/outbox-policy";
import type { EmailMessage } from "@/modules/communications/email/sender";
import {
  invitationEmail,
  passwordChangedEmail,
  resetPasswordEmail,
  verificationEmail,
} from "@/modules/communications/email/templates";
import { describeAuthEvent } from "./domain/auth-audit";
import { TOTP_ISSUER } from "./domain/totp-uri";
import { parseConsentChoices } from "@/modules/communications/domain/consent";
import { recordConsents } from "@/modules/communications/consent-store";
import { TERMS_REQUIRED, TERMS_VERSION } from "@/modules/terms/domain/terms";
import { recordTermsAcceptance } from "@/modules/terms/store";
import { loadTurnstileConfig } from "./turnstile-config";

/**
 * Autenticação (Better Auth 1.7, docs/consolidacao/01 §6). Só servidor.
 * Cada página, acção e rota valida a sessão com `auth.api.getSession`; o proxy só redirecciona.
 */
const INVITATION_DAYS = 7; // D-09 (proposta)

const turnstile = loadTurnstileConfig(process.env);

/**
 * Os envios entram na fila (email_outbox) e não são aguardados (recomendação oficial contra ataques de tempo).
 * Se o Resend falhar, a fila tenta de novo; o log fica sem o link.
 */
function deliver(message: EmailMessage, kind: EmailKind) {
  emailOutbox.enqueue(kind, message).catch((error: unknown) => {
    console.error(`[email] não foi possível pôr «${kind}» na fila: ${error instanceof Error ? error.name : "erro desconhecido"}`);
  });
}

/**
 * Alerta ao dono da conta que já existe (D-26). Não é aguardado: a resposta a quem tentou não depende dele e
 * uma falha fica só no log, sem dados pessoais.
 */
export function alertOwnerOfExistingAccount(attempt: ExistingAccountAttempt) {
  alertExistingAccount(
    {
      db: prisma,
      enqueue: (message) => emailOutbox.enqueue("security", message),
      audit: recordAudit,
      baseUrl: process.env.BETTER_AUTH_URL ?? "",
    },
    attempt,
  ).catch((error: unknown) => {
    console.error(`[email] falhou o alerta de conta existente: ${error instanceof Error ? error.name : "erro desconhecido"}`);
  });
}

type RequestLike = Request | Headers | undefined | null;

/** IP em hash e user agent do pedido, para a auditoria. */
function requestMeta(request: RequestLike): Pick<AuditEntry, "ip" | "userAgent"> {
  if (!request) return {};
  const headers = request instanceof Headers ? request : request.headers;
  return {
    ip: hashIp(getIP(request, auth.options), auditHashKey()),
    userAgent: headers.get("user-agent"),
  };
}

/**
 * Depois do registo: o NIF da empresa (D-26), a prova dos Termos e as caixas das comunicações. O email repetido
 * já foi recusado antes (gancho «before»); por defesa, só se grava quando o utilizador devolvido existe mesmo.
 */
async function recordSignUpConsents(returned: unknown, email: string | null, body: Record<string, unknown> | undefined, request: Request | Headers | undefined) {
  const choices = body?.consents;
  const userId = (returned as { user?: { id?: unknown } } | null)?.user?.id;
  if (typeof userId !== "string" || !email) return;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }).catch(() => null);
  if (user?.email !== email.toLowerCase() && user?.email !== email) return;
  const ip = requestMeta(request).ip ?? null;
  // NIF da empresa (D-26), já verificado no gancho «before»; quem veio por convite não o indica.
  const taxId = typeof body?.taxId === "string" ? body.taxId.trim().toUpperCase() : "";
  if (taxId && !(await invitationFor(prisma, body?.invitationId, email))) {
    await prisma.user.update({ where: { id: userId }, data: { signupTaxId: taxId } });
  }
  try {
    // A caixa dos Termos foi exigida antes do registo (gancho «before»); aqui fica a prova.
    await recordTermsAcceptance(prisma, userId, "sign_up", ip);
  } catch {
    // Sem a prova, a pessoa volta a aceitar ao entrar na app (página «Aceitar os Termos»).
    console.error("[termos] falhou o registo da aceitação no registo");
  }
  try {
    const recorded = await recordConsents(userId, "sign_up", parseConsentChoices(choices), ip);
    // Fila da Brevo, depois da transacção (docs/brevo.md B1): só um «sim» comercial entra.
    await enqueueConsentSync(userId, "sign_up", recorded);
  } catch {
    // O registo da conta não falha por isto; fica o aviso, sem dados pessoais.
    console.error("[consentimentos] falhou o registo das escolhas do registo");
  }
}

export const auth = betterAuth({
  appName: "VN INVOICE",
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      deliver({ to: user.email, ...resetPasswordEmail({ name: user.name, url }) }, "password_reset");
    },
    onPasswordReset: async ({ user }, request) => {
      // O Better Auth só consome o link usado; os outros pedidos da conta valeriam até expirar.
      await prisma.verification.deleteMany({
        where: { identifier: { startsWith: "reset-password:" }, value: user.id },
      });
      await recordAudit({ action: "auth.password_reset", actorId: user.id, targetType: "user", targetId: user.id, ...requestMeta(request) });
      deliver({ to: user.email, ...passwordChangedEmail({ name: user.name }) }, "password_changed");
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    // Quem tenta entrar sem ter confirmado recebe um novo link (com limite de tentativas).
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      deliver({ to: user.email, ...verificationEmail({ name: user.name, url }) }, "verification");
    },
    afterEmailVerification: async (user, request) => {
      await recordAudit({ action: "auth.email_verified", actorId: user.id, targetType: "user", targetId: user.id, ...requestMeta(request) });
    },
  },

  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 3600, max: 10 },
      "/request-password-reset": { window: 3600, max: 5 },
      "/send-verification-email": { window: 600, max: 3 },
      "/two-factor/verify-totp": { window: 60, max: 5 },
      "/two-factor/verify-backup-code": { window: 60, max: 5 },
    },
  },

  databaseHooks: {
    session: {
      create: {
        // A empresa activa é escolhida no servidor: a primeira de que o utilizador é membro.
        before: async (session) => {
          const membership = await prisma.member.findFirst({
            where: { userId: session.userId },
            orderBy: { createdAt: "asc" },
            select: { organizationId: true },
          });
          return { data: { ...session, activeOrganizationId: membership?.organizationId ?? null } };
        },
      },
    },
    user: {
      update: {
        // A activação do 2FA só muda o utilizador quando o primeiro código é confirmado.
        after: async (user, ctx) => {
          if (ctx?.path === "/two-factor/verify-totp" && (user as { twoFactorEnabled?: boolean }).twoFactorEnabled) {
            await recordAudit({
              action: "auth.two_factor_enabled",
              actorId: user.id,
              targetType: "user",
              targetId: user.id,
              ...requestMeta(ctx.request ?? ctx.headers),
            });
          }
        },
      },
    },
  },

  hooks: {
    // A sessão só existe antes de sair: o registo da saída faz-se aqui.
    before: createAuthMiddleware(async (ctx) => {
      // Termos e Condições (D-23): sem a caixa marcada na versão em vigor, a conta não se cria.
      if (ctx.path === "/sign-up/email" && ctx.body?.acceptTerms !== TERMS_VERSION) {
        throw new APIError("BAD_REQUEST", { message: TERMS_REQUIRED, code: "TERMS_NOT_ACCEPTED" });
      }
      // NIF obrigatório e nada repetido (D-26): email e NIF que já têm conta são anunciados.
      if (ctx.path === "/sign-up/email") {
        const body = ctx.body ?? {};
        const check = await checkSignUp(prisma, body);
        if (!check.ok) {
          if (check.code === SIGN_UP_CODES.EMAIL_TAKEN) alertOwnerOfExistingAccount({ reason: "email", email: String(body.email ?? "") });
          if (check.code === SIGN_UP_CODES.TAX_ID_TAKEN) alertOwnerOfExistingAccount({ reason: "tax_id", taxId: String(body.taxId ?? "") });
          throw new APIError("BAD_REQUEST", { message: check.message, code: check.code });
        }
      }
      if (ctx.path !== "/sign-out") return;
      const session = await getSessionFromCtx(ctx);
      if (!session) return;
      await recordAudit({
        action: "auth.sign_out",
        actorId: session.user.id,
        tenantId: session.session.activeOrganizationId ?? null,
        ...requestMeta(ctx.request ?? ctx.headers),
      });
    }),
    after: createAuthMiddleware(async (ctx) => {
      const returned = ctx.context.returned;
      const failed = isAPIError(returned);
      const twoFactorCookie = ctx.context.createAuthCookie("two_factor").name;
      const email = typeof ctx.body?.email === "string" ? ctx.body.email : null;
      const event = describeAuthEvent({
        path: ctx.path,
        ok: !failed,
        errorCode: failed ? (returned.body?.code ?? null) : null,
        returned: failed ? null : returned,
        sessionUserId: ctx.context.session?.user.id ?? null,
        sessionTenantId: ctx.context.session?.session.activeOrganizationId ?? null,
        newSessionUserId: ctx.context.newSession?.user.id ?? null,
        newSessionTenantId: ctx.context.newSession?.session.activeOrganizationId ?? null,
        inTwoFactorSignIn: Boolean(ctx.headers?.get("cookie")?.includes(`${twoFactorCookie}=`)),
        emailHash: email ? hashIdentifier(email, auditHashKey()) : null,
      });
      if (event) await recordAudit({ ...event, ...requestMeta(ctx.request ?? ctx.headers) });
      if (ctx.path === "/sign-up/email" && !failed) await recordSignUpConsents(returned, email, ctx.body, ctx.request ?? ctx.headers);
    }),
  },

  plugins: [
    organization({
      ac,
      roles,
      creatorRole: "owner",
      // Uma empresa nunca se apaga: os documentos fiscais emitidos têm de ser conservados (INSTRUCOES §7).
      disableOrganizationDeletion: true,
      invitationExpiresIn: INVITATION_DAYS * 24 * 60 * 60,
      sendInvitationEmail: async (data) => {
        const url = `${process.env.BETTER_AUTH_URL}/convite/${data.id}`;
        deliver(
          {
            to: data.email,
            ...invitationEmail({ inviterName: data.inviter.user.name, companyName: data.organization.name, url }),
          },
          "invitation",
        );
      },
      // Segunda barreira do limite de utilizadores, ao aceitar um convite (a primeira está no convite).
      membershipLimit: async (_user, organization) => seatLimit(prisma, organization.id),
      organizationHooks: {
        // Conta pausada (D-20): a equipa e os dados da empresa também param, mesmo para quem chama a API
        // directamente. Recusar um convite e sair da empresa continuam, porque são da própria pessoa.
        beforeUpdateOrganization: async ({ organization }) => {
          await refuseWhenPaused(organization.id);
        },
        beforeAddMember: async ({ organization }) => {
          await refuseWhenPaused(organization.id);
        },
        beforeAcceptInvitation: async ({ organization }) => {
          await refuseWhenPaused(organization.id);
        },
        beforeCancelInvitation: async ({ organization }) => {
          await refuseWhenPaused(organization.id);
        },
        beforeRemoveMember: async ({ organization }) => {
          await refuseWhenPaused(organization.id);
        },
        // A empresa nasce com o NIF do registo (D-26); sem ele, ou com um NIF que já tem conta, não nasce.
        beforeCreateOrganization: async ({ user }) => {
          const row = await prisma.user.findUnique({ where: { id: user.id }, select: { signupTaxId: true } });
          if (!row?.signupTaxId) {
            throw new APIError("BAD_REQUEST", { message: "Indique o NIF.", code: SIGN_UP_CODES.TAX_ID_REQUIRED });
          }
          if (await taxIdHasAccount(prisma, row.signupTaxId, user.id)) {
            throw new APIError("BAD_REQUEST", { message: "Já existe uma conta com este NIF.", code: SIGN_UP_CODES.TAX_ID_TAKEN });
          }
        },
        // A subscrição nasce com a empresa: trial de 30 dias a contar daqui, que nunca reinicia (D-08).
        afterCreateOrganization: async ({ organization, user }) => {
          if (await ensureSubscription(prisma, organization.id)) {
            await recordAudit({ action: "subscription.created", tenantId: organization.id, actorId: user.id, targetType: "subscription", targetId: organization.id, metadata: { status: "trialing" } });
            await enqueueTrialStarted(organization.id, user.id);
          }
          await createCompanyProfile(organization.id, organization.name, user.id);
        },
        // O proprietário é único; um convite só dá um dos papéis da matriz, nunca o «member» por omissão.
        beforeCreateInvitation: async ({ invitation }) => {
          await refuseWhenPaused(invitation.organizationId);
          if (!isInvitableRole(invitation.role)) {
            throw new APIError("BAD_REQUEST", { message: "Papel não permitido num convite.", code: "ROLE_NOT_INVITABLE" });
          }
          // Membros e convites pendentes contam para o limite do plano (doc. 04 §4). Vale também para quem
          // chama a API directamente, sem passar pelas Configurações.
          if (!canInviteAnother(await seatUsage(prisma, invitation.organizationId))) {
            throw new APIError("FORBIDDEN", { message: "Limite de utilizadores atingido.", code: SEAT_LIMIT_REACHED });
          }
        },
        beforeUpdateMemberRole: async ({ newRole, organization }) => {
          await refuseWhenPaused(organization.id);
          if (!isInvitableRole(newRole)) {
            throw new APIError("BAD_REQUEST", { message: "Papel não permitido.", code: "ROLE_NOT_ASSIGNABLE" });
          }
        },
      },
    }),
    twoFactor({
      issuer: TOTP_ISSUER,
      // Opcional para os clientes; obrigatório para a equipa da plataforma (Fase 6, doc. 01 §6).
      accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 15 * 60 },
    }),
    ...(turnstile.enabled
      ? [
          captcha({
            provider: "cloudflare-turnstile",
            secretKey: turnstile.secretKey,
            endpoints: ["/sign-up/email", "/sign-in/email", "/request-password-reset"],
            allowedHostnames: turnstile.allowedHostnames,
          }),
        ]
      : []),
    // Tem de ser o último plugin (documentação oficial).
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;

/**
 * Dados da empresa com o NIF do registo. Se outro pedido ao mesmo tempo ficou com o NIF (unicidade da
 * base), a empresa fica sem NIF e indica-o nas Configurações, onde a mesma regra volta a valer.
 */
async function createCompanyProfile(tenantId: string, name: string, userId: string) {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { signupTaxId: true } });
  const taxId = row?.signupTaxId ?? null;
  try {
    await prisma.companyProfile.create({ data: { tenantId, name, taxId, data: { ...EMPTY_COMPANY, name, taxId: taxId ?? "" } as never } });
  } catch {
    console.error("[empresa] o NIF do registo já tinha sido usado; a empresa fica sem NIF");
    await prisma.companyProfile.create({ data: { tenantId, name, taxId: null, data: { ...EMPTY_COMPANY, name } as never } }).catch(() => undefined);
    return;
  }
  // Um trial por NIF (D-08), como nas Configurações.
  if (taxId && (await claimTrialTaxId(prisma, tenantId, taxId))) {
    await recordAudit({ action: "subscription.trial_ended_tax_id", tenantId, actorId: userId, targetType: "subscription", targetId: tenantId });
    await enqueueSubscriptionExpired(tenantId, new Date());
  }
}

async function refuseWhenPaused(organizationId: string) {
  // Empresa a nascer (o proprietário entra antes do gancho que cria a subscrição): não há nada pausado.
  if (!(await prisma.subscription.findUnique({ where: { tenantId: organizationId }, select: { tenantId: true } }))) return;
  const reason = closedReason(await loadEntitlements(prisma, organizationId));
  if (reason) throw new APIError("FORBIDDEN", { message: reason, code: SUBSCRIPTION_PAUSED });
}
