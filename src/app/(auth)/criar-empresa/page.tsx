import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CreateCompanyForm } from "@/components/auth/create-company-form";
import { requireSession, restoreActiveTenant } from "@/modules/identity/session";

export const metadata: Metadata = { title: "Criar empresa" };

export default async function Page() {
  const session = await requireSession();
  // Quem já pertence a uma empresa não cria outra por engano.
  if (await restoreActiveTenant(session)) redirect("/app/dashboard");
  return <CreateCompanyForm userName={session.user.name} />;
}
