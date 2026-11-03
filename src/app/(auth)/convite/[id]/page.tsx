import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { isAPIError } from "better-auth/api";
import { AuthNotice } from "@/components/auth/auth-form";
import { InvitationResponse } from "@/components/auth/invitation-response";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { isTenantRole, TENANT_ROLE_LABELS } from "@/modules/authorization/domain/permissions";
import { auth } from "@/modules/identity/auth";
import { authErrorMessage } from "@/modules/identity/messages";
import { getSession } from "@/modules/identity/session";

export const metadata: Metadata = { title: "Convite" };

const LINK = "font-bold text-primary hover:underline";

/**
 * Aceitar ou recusar um convite para uma empresa. O Better Auth confirma no servidor que o convite
 * está pendente, dentro do prazo e que o email da sessão é o convidado.
 */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const here = `/convite/${encodeURIComponent(id)}`;
  const session = await getSession();

  if (!session) {
    return (
      <AuthNotice title="Tem um convite para uma empresa">
        Para aceitar, entre com o email para onde o convite foi enviado. Se ainda não tem conta, crie uma com esse mesmo
        email: depois de confirmar o email, volta directamente a este convite.
        <p className="mt-4 flex justify-center gap-4">
          <Link href={`/entrar?voltar=${encodeURIComponent(here)}`} className={LINK}>
            Entrar
          </Link>
          <Link href={`/registar?voltar=${encodeURIComponent(here)}`} className={LINK}>
            Criar conta
          </Link>
        </p>
      </AuthNotice>
    );
  }

  let invitation: Awaited<ReturnType<typeof auth.api.getInvitation>>;
  try {
    invitation = await auth.api.getInvitation({ query: { id }, headers: await headers() });
  } catch (error) {
    if (!isAPIError(error)) throw error;
    const code = typeof error.body?.code === "string" ? error.body.code : null;
    return (
      <AuthNotice title="Não foi possível abrir o convite">
        {authErrorMessage({ code: code ?? "INVITATION_NOT_FOUND", status: error.statusCode })}
        <p className="mt-2">Está a usar a conta {session.user.email}.</p>
        <p className="mt-4 flex justify-center gap-4">
          <Link href="/app/dashboard" className={LINK}>
            Ir para a app
          </Link>
          <SignOutButton className="text-primary hover:underline" />
        </p>
      </AuthNotice>
    );
  }

  const role = isTenantRole(invitation.role) ? TENANT_ROLE_LABELS[invitation.role] : invitation.role;
  return (
    <InvitationResponse
      invitationId={invitation.id}
      companyName={invitation.organizationName}
      inviterEmail={invitation.inviterEmail}
      roleLabel={role}
      expiresAt={new Date(invitation.expiresAt).toISOString()}
    />
  );
}
