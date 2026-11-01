import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CreateCompanyForm } from "@/components/auth/create-company-form";
import { requireSession } from "@/modules/identity/session";

export const metadata: Metadata = { title: "Criar empresa" };

export default async function Page() {
  const session = await requireSession();
  if (session.session.activeOrganizationId) redirect("/app/dashboard");
  return <CreateCompanyForm userName={session.user.name} />;
}
