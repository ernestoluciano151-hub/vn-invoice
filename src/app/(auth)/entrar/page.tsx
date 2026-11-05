import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/auth/sign-in-form";
import { safeReturnPath } from "@/modules/identity/messages";
import { getSession } from "@/modules/identity/session";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { INDEXABLE } from "@/lib/seo";

export const metadata: Metadata = { title: "Entrar", ...INDEXABLE };

export default async function Page({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  const returnTo = safeReturnPath((await searchParams).voltar);
  if (await getSession()) redirect(returnTo);
  return <SignInForm returnTo={returnTo} captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))} />;
}
