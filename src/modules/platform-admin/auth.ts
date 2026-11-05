import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getIP, getSessionFromCtx, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { captcha } from "better-auth/plugins/captcha";
import { prisma } from "@/lib/server/prisma";
import { emailOutbox } from "@/lib/server/email-outbox";
import { hashIdentifier } from "@/modules/audit/domain/audit-entry";
import { auditHashKey } from "@/modules/audit/recorder";
import { platformPasswordChangedEmail, platformPasswordLinkEmail } from "@/modules/communications/email/templates";
import type { EmailKind } from "@/modules/communications/email/outbox-policy";
import type { EmailMessage } from "@/modules/communications/email/sender";
import { loadTurnstileConfig } from "@/modules/identity/turnstile-config";
import { recordPlatformAudit } from "./audit";
import { isolatedTwoFactor, PLATFORM_TWO_FACTOR_MODEL } from "./two-factor-plugin";
import { loadPlatformConfig, PlatformConfigError } from "./domain/config";
import { PLATFORM_MAX_PASSWORD, PLATFORM_MIN_PASSWORD, PLATFORM_SESSION_SECONDS } from "./domain/session-policy";

/**
 * Autenticação da equipa da plataforma (backoffice, D-33). Segunda instância do Better Auth, separada da dos
 * clientes (src/modules/identity/auth.ts): tabelas `platform_*`, cookie `vn-staff.*`, segredo próprio e rotas em
 * `/api/platform-auth`. Uma sessão de cliente não serve aqui e uma sessão da equipa não serve na área de cliente.
 *
 * - Registo desligado: as contas nascem pelo arranque (scripts/platform-bootstrap.ts) ou por convite de um
 *   PLATFORM_ADMIN; a senha define-se pelo link de nova senha.
 * - 2FA obrigatório: sem ele, a guarda só deixa abrir a página de activação.
 * - Sessão de 8 horas sem renovação; os 30 minutos sem actividade são verificados pela guarda (guards.ts).
 * - Sem «confiar neste dispositivo», sem desligar o 2FA e sem mudar o perfil pela API.
 */
export const PLATFORM_AUTH_BASE_PATH = "/api/platform-auth";
export const PLATFORM_COOKIE_PREFIX = "vn-staff";
const TWO_FACTOR_ISSUER = "VN INVOICE Backoffice";
/** Convite e nova senha usam o mesmo link (doc. 03 §3.3). */
export const PLATFORM_LINK_HOURS = 24;

/** Rotas do Better Auth que a equipa não usa: perfil, email, contas ligadas, registo e o 2FA por email. */
const DISABLED_PATHS = [
  "/sign-up/email",
  "/sign-in/social",
  "/callback/:id",
  "/link-social",
  "/unlink-account",
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
  "/update-user",
  "/update-session",
  "/change-email",
  "/delete-user",
  "/delete-user/callback",
  "/verify-email",
  "/send-verification-email",
  "/two-factor/disable",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
];

function deliver(message: EmailMessage, kind: EmailKind) {
  emailOutbox.enqueue(kind, message).catch((error: unknown) => {
    console.error(`[backoffice/email] não foi possível pôr «${kind}» na fila: ${error instanceof Error ? error.name : "erro desconhecido"}`);
  });
}

function build() {
  const config = loadPlatformConfig(process.env);
  if (!config.enabled) throw new PlatformConfigError("O backoffice está desligado (falta PLATFORM_AUTH_URL).");
  const turnstile = loadTurnstileConfig(process.env);

  function meta(request: Request | Headers | undefined | null) {
    if (!request) return {};
    const headers = request instanceof Headers ? request : request.headers;
    return { ip: getIP(request, instance.options), userAgent: headers.get("user-agent") };
  }

  const instance = betterAuth({
    appName: "VN INVOICE Backoffice",
    baseURL: config.url,
    basePath: PLATFORM_AUTH_BASE_PATH,
    secret: config.secret,
    trustedOrigins: [config.origin],
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    disabledPaths: DISABLED_PATHS,

    user: { modelName: "platformUser" },
    session: {
      modelName: "platformSession",
      expiresIn: PLATFORM_SESSION_SECONDS,
      disableSessionRefresh: true,
    },
    account: { modelName: "platformAccount", accountLinking: { enabled: false } },
    verification: { modelName: "platformVerification" },

    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: false,
      minPasswordLength: PLATFORM_MIN_PASSWORD,
      maxPasswordLength: PLATFORM_MAX_PASSWORD,
      resetPasswordTokenExpiresIn: PLATFORM_LINK_HOURS * 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        const row = await prisma.platformUser.findUnique({
          where: { id: user.id },
          select: { active: true, _count: { select: { accounts: true } } },
        });
        // Conta desactivada: a resposta é a mesma (não revela nada), mas o email não sai.
        if (!row?.active) return;
        const firstTime = row._count.accounts === 0;
        deliver({ to: user.email, ...platformPasswordLinkEmail({ name: user.name, url, firstTime }) }, firstTime ? "invitation" : "password_reset");
      },
      onPasswordReset: async ({ user }, request) => {
        await prisma.platformUser.update({ where: { id: user.id }, data: { emailVerified: true } });
        // O Better Auth só consome o link usado; os outros da mesma conta deixam de valer já.
        await prisma.platformVerification.deleteMany({ where: { identifier: { startsWith: "reset-password:" }, value: user.id } });
        const role = await roleOf(user.id);
        await recordPlatformAudit({ action: "platform.password_set", actorId: user.id, actorRole: role, targetType: "platform_user", targetId: user.id, ...meta(request) });
        deliver({ to: user.email, ...platformPasswordChangedEmail({ name: user.name }) }, "password_changed");
      },
    },

    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "platformRateLimit",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/reset-password": { window: 600, max: 5 },
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
        "/two-factor/enable": { window: 600, max: 5 },
      },
    },

    advanced: {
      cookiePrefix: PLATFORM_COOKIE_PREFIX,
      useSecureCookies: config.secureCookies,
    },

    databaseHooks: {
      session: {
        create: {
          // Segunda barreira: uma conta desactivada nunca recebe sessão (a primeira está no gancho da entrada).
          before: async (session) => {
            const user = await prisma.platformUser.findUnique({ where: { id: session.userId }, select: { active: true } });
            return user?.active ? { data: session } : false;
          },
        },
      },
    },

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email") {
          const email = typeof ctx.body?.email === "string" ? ctx.body.email.trim().toLowerCase() : "";
          const user = email ? await prisma.platformUser.findUnique({ where: { email }, select: { active: true } }) : null;
          // A mesma resposta que uma senha errada: não revela que a conta existe.
          if (user && !user.active) throw new APIError("UNAUTHORIZED", { message: "Invalid email or password", code: "INVALID_EMAIL_OR_PASSWORD" });
        }
        // Sem «confiar neste dispositivo»: o código pede-se em cada entrada (D-33).
        if ((ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code") && ctx.body?.trustDevice) {
          throw new APIError("BAD_REQUEST", { message: "Trust device is not allowed", code: "TRUST_DEVICE_NOT_ALLOWED" });
        }
        // O 2FA activa-se uma vez; para mudar de telemóvel, um administrador repõe-no na Equipa.
        if (ctx.path === "/two-factor/enable") {
          const session = await getSessionFromCtx(ctx);
          if (session && (session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled) {
            throw new APIError("BAD_REQUEST", { message: "Two factor already enabled", code: "TWO_FACTOR_ALREADY_ENABLED" });
          }
        }
        if (ctx.path === "/sign-out") {
          const session = await getSessionFromCtx(ctx);
          if (session) {
            await recordPlatformAudit({ action: "platform.sign_out", actorId: session.user.id, actorRole: await roleOf(session.user.id), ...meta(ctx.request ?? ctx.headers) });
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const returned = ctx.context.returned;
        const failed = isAPIError(returned);
        const request = meta(ctx.request ?? ctx.headers);
        if (ctx.path === "/sign-in/email") {
          if (failed) {
            const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
            await recordPlatformAudit({
              action: "platform.sign_in_failed",
              metadata: { code: returned.body?.code ?? null, emailHash: email ? hashIdentifier(email, auditHashKey()) : null },
              ...request,
            });
            return;
          }
          const challenge = Boolean(returned && typeof returned === "object" && "twoFactorRedirect" in returned && returned.twoFactorRedirect);
          const userId = ctx.context.newSession?.user.id ?? null;
          await recordPlatformAudit({
            action: challenge ? "platform.sign_in_password_ok" : "platform.sign_in",
            actorId: userId,
            actorRole: userId ? await roleOf(userId) : null,
            metadata: { twoFactor: challenge ? "pending" : "not_enrolled" },
            ...request,
          });
          return;
        }
        if (ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code") {
          const method = ctx.path.endsWith("totp") ? "totp" : "backup_code";
          if (failed) {
            await recordPlatformAudit({ action: "platform.two_factor_failed", metadata: { method, code: returned.body?.code ?? null }, ...request });
            return;
          }
          // Com sessão aberta, o código confirmou a activação do 2FA; sem ela, foi o segundo passo da entrada.
          const enrolling = Boolean(ctx.context.session);
          const userId = ctx.context.newSession?.user.id ?? ctx.context.session?.user.id ?? null;
          await recordPlatformAudit({
            action: enrolling ? "platform.two_factor_enabled" : "platform.sign_in",
            actorId: userId,
            actorRole: userId ? await roleOf(userId) : null,
            metadata: enrolling ? undefined : { twoFactor: method },
            ...request,
          });
        }
      }),
    },

    plugins: [
      // Tabela própria sem mexer no esquema partilhado com a área de cliente (ver two-factor-plugin.ts).
      isolatedTwoFactor({ issuer: TWO_FACTOR_ISSUER, accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 15 * 60 } }, PLATFORM_TWO_FACTOR_MODEL),
      ...(turnstile.enabled
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: turnstile.secretKey,
              endpoints: ["/sign-in/email", "/request-password-reset"],
              allowedHostnames: turnstile.allowedHostnames ? [...turnstile.allowedHostnames, new URL(config.url).hostname] : undefined,
            }),
          ]
        : []),
      // Tem de ser o último plugin (documentação oficial).
      nextCookies(),
    ],
  });
  return instance;
}

async function roleOf(userId: string): Promise<string | null> {
  const row = await prisma.platformUser.findUnique({ where: { id: userId }, select: { role: true } }).catch(() => null);
  return row?.role ?? null;
}

type PlatformAuth = ReturnType<typeof build>;
let instance: PlatformAuth | null = null;

/**
 * A instância cria-se no primeiro uso, não ao carregar o módulo: assim o `next build` e a área de cliente não
 * dependem da configuração do backoffice. Com a configuração errada, o erro aparece no primeiro pedido.
 */
export function platformAuth(): PlatformAuth {
  instance ??= build();
  return instance;
}

export const TWO_FACTOR_ISSUER_NAME = TWO_FACTOR_ISSUER;
