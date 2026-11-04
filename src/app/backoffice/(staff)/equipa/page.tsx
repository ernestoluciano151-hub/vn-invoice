import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { TeamManager } from "@/components/backoffice/team-manager";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";
import { listTeam } from "@/modules/platform-admin/team-store";

export const metadata: Metadata = { title: "Equipa" };

export default async function Page() {
  const context = await requirePlatformPermission("team.manage");
  const team = await listTeam();
  return (
    <>
      <PageHeader title="Equipa" description="Quem tem acesso ao backoffice, com que papel, e quando entrou pela última vez." />
      <TeamManager team={team} you={context.userId} />
    </>
  );
}
