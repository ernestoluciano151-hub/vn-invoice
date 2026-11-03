import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { safeReturnPath } from "@/modules/identity/messages";
import { getSession } from "@/modules/identity/session";

export const metadata: Metadata = { title: "Verificação em dois passos" };

export default async function Page({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  const returnTo = safeReturnPath((await searchParams).voltar);
  if (await getSession()) redirect(returnTo);
  return <TwoFactorForm returnTo={returnTo} />;
}
