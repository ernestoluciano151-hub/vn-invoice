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
import { emailOutbox } from "@/lib/server/email-outbox";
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
 * Caixas do registo (por marcar). Com um email já registado, o Better Auth responde com um utilizador
 * fictício (para não revelar contas): nesse caso o id não existe e nada é gravado.
 */
async function recordSignUpConsents(returned: unknown, email: string | null, choices: unknown, request: Request | Headers | undefined) {
  const userId = (returned as { user?: { id?: unknown } } | null)?.user?.id;
  if (typeof userId !== "string" || !email) return;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (user?.email !== email.toLowerCase() && user?.email !== email) return;
    await recordConsents(userId, "sign_up", parseConsentChoices(choices), requestMeta(request).ip ?? null);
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
    minPasswordLength: 10,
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
      if (ctx.path === "/sign-up/email" && !failed) await recordSignUpConsents(returned, email, ctx.body?.consents, ctx.request ?? ctx.headers);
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
      membershipLimit: async () => seatLimit(),
      organizationHooks: {
        // O proprietário é único; um convite só dá um dos papéis da matriz, nunca o «member» por omissão.
        beforeCreateInvitation: async ({ invitation }) => {
          if (!isInvitableRole(invitation.role)) {
            throw new APIError("BAD_REQUEST", { message: "Papel não permitido num convite.", code: "ROLE_NOT_INVITABLE" });
          }
          // Membros e convites pendentes contam para o limite do plano (doc. 04 §4). Vale também para quem
          // chama a API directamente, sem passar pelas Configurações.
          if (!canInviteAnother(await seatUsage(prisma, invitation.organizationId))) {
            throw new APIError("FORBIDDEN", { message: "Limite de utilizadores atingido.", code: SEAT_LIMIT_REACHED });
          }
        },
        beforeUpdateMemberRole: async ({ newRole }) => {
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
