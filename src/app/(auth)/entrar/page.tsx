import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/auth/sign-in-form";
import { safeReturnPath } from "@/modules/identity/messages";
import { getSession } from "@/modules/identity/session";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { indexable } from "@/lib/seo";

type Props = { searchParams: Promise<{ voltar?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: "Entrar", ...indexable(Boolean((await searchParams).voltar)) };
}

export default async function Page({ searchParams }: Props) {
  const returnTo = safeReturnPath((await searchParams).voltar);
  if (await getSession()) redirect(returnTo);
  return <SignInForm returnTo={returnTo} captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))} />;
}
