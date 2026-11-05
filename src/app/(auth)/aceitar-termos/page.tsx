import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcceptTermsForm } from "@/components/terms/accept-terms-form";
import { prisma } from "@/lib/server/prisma";
import { requireSession } from "@/modules/identity/session";
import { TERMS_VERSION } from "@/modules/terms/domain/terms";
import { hasAcceptedTerms } from "@/modules/terms/store";

export const metadata: Metadata = { title: "Termos e Condições" };

/** Quem já tem conta e ainda não aceitou a versão em vigor dos Termos (D-23) passa por aqui antes da app. */
export default async function Page() {
  const session = await requireSession();
  if (await hasAcceptedTerms(prisma, session.user.id)) redirect("/app/dashboard");
  return <AcceptTermsForm version={TERMS_VERSION} />;
}
