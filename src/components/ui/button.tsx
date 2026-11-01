import Link from "next/link";
import type { ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

type Variant = "accent" | "glass" | "dark" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "icon";

const VARIANTS: Record<Variant, string> = {
  accent: "glass-accent hover:brightness-110",
  glass: "glass-subtle text-ink hover:bg-white/80",
  dark: "bg-slate-900 text-white shadow-md shadow-slate-900/20 hover:bg-slate-800",
  ghost: "text-primary hover:text-primary-strong hover:bg-white/50",
  danger: "text-ink-subtle hover:text-danger-ink hover:bg-red-50/70",
};

const SIZES: Record<Size, string> = {
  sm: "min-h-9 px-3 py-1.5 text-xs gap-1.5",
  md: "min-h-10 px-4 py-2 text-xs gap-2",
  lg: "min-h-12 px-5 py-3 text-sm gap-2",
  icon: "size-10 justify-center",
};

export function buttonClasses(variant: Variant = "glass", size: Size = "md", className?: string) {
  return cn(
    "focus-ring inline-flex items-center justify-center rounded-control font-display font-bold",
    "transition-[transform,filter,background-color,color] duration-200 active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-55 cursor-pointer select-none",
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}

export type GlassButtonProps = ComponentProps<"button"> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
};

export function GlassButton({
  variant = "glass",
  size = "md",
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: GlassButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function GlassLinkButton({
  variant = "glass",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />;
}
