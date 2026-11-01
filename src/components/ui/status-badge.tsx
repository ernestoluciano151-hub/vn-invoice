import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type StatusTone = "success" | "warning" | "danger" | "neutral" | "info" | "demo";

const TONES: Record<StatusTone, { box: string; dot: string }> = {
  success: { box: "bg-emerald-50/80 text-success-ink border-emerald-200", dot: "bg-success" },
  warning: { box: "bg-amber-50/85 text-warning-ink border-amber-200", dot: "bg-warning" },
  danger: { box: "bg-red-50/85 text-danger-ink border-red-200", dot: "bg-danger" },
  neutral: { box: "bg-slate-100/80 text-slate-600 border-slate-200", dot: "bg-slate-400" },
  info: { box: "bg-blue-50/85 text-blue-700 border-blue-200", dot: "bg-primary" },
  demo: { box: "bg-violet-50/85 text-violet-700 border-violet-200", dot: "bg-violet-500" },
};

export function StatusBadge({
  tone = "neutral",
  children,
  dot = true,
  className,
}: {
  tone?: StatusTone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
        t.box,
        className,
      )}
    >
      {dot && <span aria-hidden className={cn("size-1.5 rounded-full", t.dot)} />}
      {children}
    </span>
  );
}

/** Selo para tudo o que vem de fixtures de demonstração. */
export function DemoBadge({ className }: { className?: string }) {
  return (
    <StatusBadge tone="demo" className={className}>
      Demonstração
    </StatusBadge>
  );
}
