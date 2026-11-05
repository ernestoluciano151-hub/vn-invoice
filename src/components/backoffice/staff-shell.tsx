"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Brand } from "@/components/layout/brand";
import { cn } from "@/lib/cn";
import { platformAuthClient } from "@/modules/platform-admin/auth-client";

/** Moldura das páginas da equipa: marca, áreas que o papel pode abrir, quem está a usar e sair. */
export function StaffShell({
  nav,
  user,
  children,
}: {
  nav: { href: string; label: string }[];
  user: { name: string; roleLabel: string };
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  async function signOut() {
    setLeaving(true);
    await platformAuthClient.signOut().catch(() => undefined);
    router.push("/backoffice/entrar?motivo=saida");
    router.refresh();
  }

  return (
    <div className="relative z-10 min-h-dvh">
      <header className="border-b border-white/10 bg-slate-950/60 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-2 rounded-full bg-white/90 py-1.5 pl-1.5 pr-4">
            <Brand />
            <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Backoffice</span>
          </div>
          <div className="ml-auto flex items-center gap-3 text-xs text-slate-300">
            <span>
              <span className="font-semibold text-white">{user.name}</span> · {user.roleLabel}
            </span>
            <button
              type="button"
              onClick={signOut}
              disabled={leaving}
              className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 font-semibold text-white hover:bg-white/10 disabled:opacity-60"
            >
              <LogOut aria-hidden className="size-3.5" />
              Sair
            </button>
          </div>
        </div>
        <nav aria-label="Áreas do backoffice" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          {nav.map((item) => {
            const active = item.href === "/backoffice" ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-ring whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold",
                  active ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10 hover:text-white",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
