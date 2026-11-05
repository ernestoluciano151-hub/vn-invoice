import type { Metadata } from "next";
import { AuthNotice } from "@/components/auth/auth-form";
import { PlatformRequestLinkForm, PlatformSetPasswordForm } from "@/components/backoffice/auth-forms";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { onPlatformHost } from "@/modules/platform-admin/guards";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Definir a senha" };

// O link do convite e o de nova senha chegam aqui com ?token=… (válido) ou ?error=INVALID_TOKEN.
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  if (!(await onPlatformHost())) notFound();
  const { token, error } = await searchParams;
  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <AuthNotice title="Este link já não serve">O link expirou ou já foi usado. Peça outro abaixo.</AuthNotice>
        <PlatformRequestLinkForm captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))} />
      </div>
    );
  }
  if (token) return <PlatformSetPasswordForm token={token} />;
  return <PlatformRequestLinkForm captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))} />;
}
