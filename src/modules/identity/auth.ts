import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";
import { prisma } from "@/lib/server/prisma";
import { ac, roles } from "@/modules/authorization/access";
import { createEmailSender, loadEmailConfig, type EmailMessage } from "@/modules/communications/email/sender";
import {
  invitationEmail,
  passwordChangedEmail,
  resetPasswordEmail,
  verificationEmail,
} from "@/modules/communications/email/templates";

/**
 * Autenticação (Better Auth 1.7, docs/consolidacao/01 §6). Só servidor.
 * Cada página, acção e rota valida a sessão com `auth.api.getSession`; o proxy só redirecciona.
 */
const INVITATION_DAYS = 7; // D-09 (proposta)

const emailSender = createEmailSender(loadEmailConfig(process.env));

/** Os envios não são aguardados (recomendação oficial contra ataques de tempo). Falhas ficam no log, sem o link. */
function deliver(message: EmailMessage, kind: string) {
  emailSender.send(message).catch((error: unknown) => {
    console.error(`[email] falhou o envio «${kind}»: ${error instanceof Error ? error.message : "erro desconhecido"}`);
  });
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
      deliver({ to: user.email, ...resetPasswordEmail({ name: user.name, url }) }, "nova senha");
    },
    onPasswordReset: async ({ user }) => {
      // O Better Auth só consome o link usado; os outros pedidos da conta valeriam até expirar.
      await prisma.verification.deleteMany({
        where: { identifier: { startsWith: "reset-password:" }, value: user.id },
      });
      deliver({ to: user.email, ...passwordChangedEmail({ name: user.name }) }, "senha alterada");
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    // Quem tenta entrar sem ter confirmado recebe um novo link (com limite de tentativas).
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      deliver({ to: user.email, ...verificationEmail({ name: user.name, url }) }, "verificação");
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
          "convite",
        );
      },
    }),
    // Tem de ser o último plugin (documentação oficial).
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
