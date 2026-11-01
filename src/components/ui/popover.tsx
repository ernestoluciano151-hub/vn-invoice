"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Popover simples: abre por botão, fecha com Escape ou clique fora. */
export function Popover({
  trigger,
  children,
  align = "end",
  panelClassName,
  label,
}: {
  /** `aria` é para espalhar no botão; `open`/`toggle` ficam fora do DOM. */
  trigger: (props: { open: boolean; toggle: () => void; aria: { "aria-expanded": boolean; "aria-controls"?: string } }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  panelClassName?: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      {trigger({
        open,
        toggle: () => setOpen((o) => !o),
        aria: { "aria-expanded": open, "aria-controls": open ? panelId : undefined },
      })}
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={label}
          // Dentro de outro vidro (a topbar) o desfoque não se aplica: o fundo fica quase opaco para se ler.
          className={cn(
            "glass animate-fade-up absolute top-full z-50 mt-2 w-80 [--vn-glass-bg:rgba(248,249,255,0.96)] max-w-[calc(100vw-2rem)] rounded-glass p-2",
            align === "end" ? "right-0" : "left-0",
            panelClassName,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
