"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { SidebarContent } from "./sidebar";

/** Menu móvel: gaveta lateral sobre <dialog> (focus trap e Escape nativos). */
export function MobileNav() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  // Fecha ao mudar de rota.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  return (
    <>
      <GlassButton size="icon" variant="glass" className="lg:hidden" aria-label="Abrir menu" onClick={() => setOpen(true)}>
        <Menu className="size-5" />
      </GlassButton>
      <dialog
        ref={ref}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === ref.current && setOpen(false)}
        className="m-0 h-dvh max-h-none w-[min(20rem,88vw)] max-w-none bg-transparent p-3 open:animate-slide-in"
      >
        {open && (
          <div className="glass relative h-full overflow-y-auto rounded-[1.75rem] p-4">
            <GlassButton
              size="icon"
              variant="ghost"
              className="absolute right-3 top-5"
              aria-label="Fechar menu"
              onClick={() => setOpen(false)}
            >
              <X className="size-5" />
            </GlassButton>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </div>
        )}
      </dialog>
    </>
  );
}
