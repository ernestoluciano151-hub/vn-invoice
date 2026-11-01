import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { isEmailConfigured } from "@/modules/communications/email/sender";
import { getSession } from "@/modules/identity/session";

export const metadata: Metadata = { title: "Criar conta" };

export default async function Page() {
  if (await getSession()) redirect("/app/dashboard");
  return <SignUpForm emailReady={isEmailConfigured(process.env)} />;
}
