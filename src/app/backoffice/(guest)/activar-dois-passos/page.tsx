import type { Metadata } from "next";
import { EnrolTwoFactor } from "@/components/backoffice/enrol-two-factor";
import { requirePlatformEnrolment } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Activar a verificação em dois passos" };

export default async function Page() {
  const context = await requirePlatformEnrolment();
  return <EnrolTwoFactor name={context.name} />;
}
