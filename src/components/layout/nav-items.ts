import {
  BarChart3,
  CreditCard,
  FilePlus2,
  Gem,
  LayoutDashboard,
  LifeBuoy,
  Package,
  ReceiptText,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operações",
    items: [
      { href: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/app/invoices/new", label: "Emitir factura", icon: FilePlus2 },
      { href: "/app/invoices", label: "Facturas e recibos", icon: ReceiptText },
      { href: "/app/customers", label: "Clientes", icon: Users },
      { href: "/app/products", label: "Produtos e serviços", icon: Package },
      { href: "/app/payments", label: "Pagamentos", icon: CreditCard },
    ],
  },
  {
    label: "Gestão",
    items: [
      { href: "/app/reports", label: "Relatórios", icon: BarChart3 },
      { href: "/app/subscription", label: "Subscrição", icon: Gem },
    ],
  },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: "/app/help", label: "Ajuda e suporte", icon: LifeBuoy },
  { href: "/app/settings", label: "Configurações", icon: Settings },
];

const ALL_HREFS = [...NAV_GROUPS.flatMap((g) => g.items), ...SECONDARY_NAV].map((i) => i.href);

/** O item activo é o href mais longo que corresponde à rota actual. */
export function activeHref(pathname: string): string | null {
  let best: string | null = null;
  for (const href of ALL_HREFS) {
    if (pathname === href || pathname.startsWith(`${href}/`)) {
      if (!best || href.length > best.length) best = href;
    }
  }
  return best;
}
