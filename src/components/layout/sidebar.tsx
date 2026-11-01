"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { initials } from "@/modules/identity/messages";
import { useAccount } from "./account-context";
import { Brand } from "./brand";
import { NAV_GROUPS, SECONDARY_NAV, activeHref, type NavItem } from "./nav-items";

function NavLink({ item, active, compact, onNavigate }: { item: NavItem; active: boolean; compact?: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-ring group flex items-center gap-3 rounded-control transition-all duration-200",
        compact ? "px-3.5 py-2 text-xs font-medium" : "px-3.5 py-2.5 text-sm font-medium",
        active
          ? "border border-white/30 bg-gradient-to-r from-blue-600/95 to-indigo-600/90 font-semibold text-white shadow-lg shadow-blue-600/25"
          : "text-ink-muted hover:bg-white/60 hover:text-ink",
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          compact ? "size-4" : "size-[18px]",
          active ? "text-white" : "text-ink-faint transition-colors group-hover:text-primary",
        )}
      />
      <span className="truncate">{item.label}</span>
      {active && !compact && <span aria-hidden className="ml-auto size-2 rounded-full bg-cyan-300" />}
    </Link>
  );
}

/** Conteúdo da navegação — usado na sidebar desktop e no menu móvel. */
export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const current = activeHref(pathname);
  const account = useAccount();

  return (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="flex flex-col gap-4">
        <div className="flex h-14 items-center px-2">
          <Brand />
        </div>

        {/* Empresa activa da sessão; os documentos e clientes ainda são de demonstração. */}
        <div className="glass-subtle flex items-center gap-2 rounded-control p-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 font-display text-xs font-bold text-white shadow-sm ring-2 ring-white/60">
              {initials(account.tenantName)}
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-display text-xs font-bold text-ink">{account.tenantName}</span>
              <span className="truncate text-[11px] font-medium text-violet-700">Dados de demonstração</span>
            </div>
          </div>
        </div>

        <nav aria-label="Navegação principal" className="flex flex-col gap-1">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-1">
              <div className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-widest text-ink-faint">
                {group.label}
              </div>
              {group.items.map((item) => (
                <NavLink key={item.href} item={item} active={current === item.href} onNavigate={onNavigate} />
              ))}
            </div>
          ))}
        </nav>
      </div>

      <div className="flex flex-col gap-2.5">
        <nav aria-label="Navegação secundária" className="flex flex-col gap-1">
          {SECONDARY_NAV.map((item) => (
            <NavLink key={item.href} item={item} active={current === item.href} compact onNavigate={onNavigate} />
          ))}
        </nav>
        {/* Estado honesto do ambiente — nenhuma certificação é reivindicada. */}
        <div className="glass-subtle flex items-center gap-2.5 rounded-control p-3">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-warning ring-4 ring-amber-500/20" />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-bold leading-none text-ink">Ambiente de desenvolvimento</span>
            <span className="mt-1 truncate text-[10px] font-medium text-ink-subtle">Sem certificação fiscal</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  return (
    <aside className="glass fixed bottom-4 left-4 top-4 z-40 hidden w-72 overflow-y-auto rounded-[1.75rem] p-4 lg:block">
      <SidebarContent />
    </aside>
  );
}
