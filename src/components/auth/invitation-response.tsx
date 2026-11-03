"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GlassButton } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage } from "@/modules/identity/messages";
import { AuthNotice } from "./auth-form";

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", timeZone: "Africa/Luanda" });

export function InvitationResponse({
  invitationId,
  companyName,
  inviterEmail,
  roleLabel,
  expiresAt,
}: {
  invitationId: string;
  companyName: string;
  inviterEmail: string;
  roleLabel: string;
  expiresAt: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState(false);

  async function accept() {
    setLoading("accept");
    setError(null);
    // Ao aceitar, o Better Auth torna esta empresa a activa da sessão.
    const { error: failure } = await authClient.organization.acceptInvitation({ invitationId });
    if (failure) {
      setLoading(null);
      return setError(authErrorMessage(failure));
    }
    router.push("/app/dashboard");
    router.refresh();
  }

  async function reject() {
    setLoading("reject");
    setError(null);
    const { error: failure } = await authClient.organization.rejectInvitation({ invitationId });
    setLoading(null);
    if (failure) return setError(authErrorMessage(failure));
    setRejected(true);
  }

  if (rejected) {
    return (
      <AuthNotice title="Convite recusado">
        Avisámos que não aceitou. Se mudar de ideias, peça um convite novo a {inviterEmail}.
      </AuthNotice>
    );
  }

  return (
    <GlassCard>
      <h1 className="font-display text-xl font-bold text-ink">Convite de {companyName}</h1>
      <p className="mt-2 text-xs leading-relaxed text-ink-subtle">
        {inviterEmail} enviou-lhe um convite para trabalhar na empresa <strong className="text-ink">{companyName}</strong>{" "}
        como <strong className="text-ink">{roleLabel}</strong>. O convite vale até {DATE.format(new Date(expiresAt))}.
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-col gap-2">
        <GlassButton variant="accent" size="lg" loading={loading === "accept"} disabled={loading !== null} onClick={accept}>
          Aceitar o convite
        </GlassButton>
        <GlassButton variant="ghost" loading={loading === "reject"} disabled={loading !== null} onClick={reject}>
          Recusar
        </GlassButton>
      </div>
    </GlassCard>
  );
}
