import type { Metadata } from "next";
import { PlatformTwoFactorForm } from "@/components/backoffice/auth-forms";
import { requirePlatformGuest } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Verificação em dois passos" };

export default async function Page() {
  await requirePlatformGuest();
  return <PlatformTwoFactorForm />;
}
