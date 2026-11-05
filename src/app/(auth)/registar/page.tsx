import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { isEmailConfigured } from "@/modules/communications/email/sender";
import { safeReturnPath } from "@/modules/identity/messages";
import { getSession } from "@/modules/identity/session";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { indexable } from "@/lib/seo";

type Props = { searchParams: Promise<{ voltar?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: "Criar conta", ...indexable(Boolean((await searchParams).voltar)) };
}

export default async function Page({ searchParams }: Props) {
  // Depois de confirmar o email: criar a empresa, ou voltar ao convite que trouxe a pessoa até aqui.
  const afterVerification = safeReturnPath((await searchParams).voltar, "/criar-empresa");
  if (await getSession()) redirect("/app/dashboard");
  return <SignUpForm afterVerification={afterVerification} emailReady={isEmailConfigured(process.env)} captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))} />;
}
