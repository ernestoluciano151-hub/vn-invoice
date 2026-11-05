import { StaffShell } from "@/components/backoffice/staff-shell";
import { navFor } from "@/modules/platform-admin/domain/nav";
import { PLATFORM_ROLE_LABELS } from "@/modules/platform-admin/domain/permissions";
import { requirePlatformSession } from "@/modules/platform-admin/guards";

/**
 * Páginas da equipa. O layout verifica a sessão para montar a navegação, mas não é a barreira: cada página
 * chama a sua guarda, porque o layout não volta a correr quando se navega entre páginas.
 */
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const context = await requirePlatformSession();
  return (
    <StaffShell nav={navFor(context.role).map(({ href, label }) => ({ href, label }))} user={{ name: context.name, roleLabel: PLATFORM_ROLE_LABELS[context.role] }}>
      {children}
    </StaffShell>
  );
}
