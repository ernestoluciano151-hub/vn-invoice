import type { Metadata } from "next";
import { PlatformSignInForm } from "@/components/backoffice/auth-forms";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { requirePlatformGuest } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Entrar" };

const NOTICES: Record<string, string> = {
  inactividade: "A sessão terminou depois de 30 minutos sem actividade. Entre outra vez.",
  saida: "Saiu do backoffice.",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  await requirePlatformGuest();
  const { motivo } = await searchParams;
  return <PlatformSignInForm captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))} notice={(motivo && NOTICES[motivo]) || null} />;
}
