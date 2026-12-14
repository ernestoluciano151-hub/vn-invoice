/** Navegação do backoffice: cada papel só vê as áreas que pode abrir (as páginas voltam a verificar). Puro. */
import { platformCan, type PlatformPermission, type PlatformRole } from "./permissions.ts";

export type PlatformNavItem = { href: string; label: string; permission: PlatformPermission | null };

export const PLATFORM_NAV: readonly PlatformNavItem[] = [
  { href: "/backoffice", label: "Painel", permission: null },
  { href: "/backoffice/empresas", label: "Empresas", permission: "company.read" },
  { href: "/backoffice/pagamentos", label: "Pagamentos", permission: "payment.read" },
  { href: "/backoffice/suporte", label: "Suporte", permission: "support.read" },
  { href: "/backoffice/comercial", label: "Comercial", permission: "settings.read" },
  { href: "/backoffice/eliminacoes", label: "Pedidos de eliminação", permission: "deletion.read" },
  { href: "/backoffice/monitorizacao", label: "Monitorização", permission: "monitoring.read" },
  { href: "/backoffice/agt", label: "Revisão AGT", permission: "agt.review.read" },
  { href: "/backoffice/equipa", label: "Equipa", permission: "team.manage" },
  { href: "/backoffice/auditoria", label: "Auditoria", permission: "audit.read" },
];

export function navFor(role: PlatformRole): PlatformNavItem[] {
  return PLATFORM_NAV.filter((item) => item.permission === null || platformCan(role, item.permission));
}
