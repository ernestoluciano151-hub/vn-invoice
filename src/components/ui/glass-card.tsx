import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Cartão principal Liquid Glass (secções do ecrã). */
export function GlassCard({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      className={cn("glass glass-specular rounded-glass p-5 sm:p-6", className)}
      {...props}
    />
  );
}

/** Painel interno mais discreto, dentro de um GlassCard. */
export function GlassPanel({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("glass-subtle rounded-control", className)} {...props} />;
}

const ICON_TONES = {
  blue: "from-blue-500/20 to-indigo-500/20 border-blue-500/30 text-blue-600",
  indigo: "from-indigo-500/20 to-purple-500/20 border-indigo-500/30 text-indigo-600",
  cyan: "from-cyan-500/20 to-blue-500/20 border-cyan-500/30 text-cyan-700",
  violet: "from-violet-500/20 to-blue-500/20 border-violet-500/30 text-violet-600",
} as const;

/** Cabeçalho de secção: ícone em vidro + título + descrição + acção opcional. */
export function SectionHeader({
  icon,
  tone = "blue",
  title,
  description,
  action,
  titleId,
}: {
  icon: ReactNode;
  tone?: keyof typeof ICON_TONES;
  title: string;
  description?: string;
  action?: ReactNode;
  titleId?: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <div
          aria-hidden
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-control border bg-gradient-to-br shadow-sm",
            ICON_TONES[tone],
          )}
        >
          {icon}
        </div>
        <div className="min-w-0">
          <h2 id={titleId} className="font-display text-base font-bold text-ink">
            {title}
          </h2>
          {description && <p className="text-xs text-ink-subtle">{description}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}
