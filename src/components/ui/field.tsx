"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

const CONTROL = "glass-input w-full rounded-control px-3 py-2 text-sm sm:text-xs font-semibold min-h-10";

/** Rótulo + controlo + mensagem de ajuda/erro, com ligações ARIA. */
export function Field({
  label,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
        {label}
      </label>
      {children({ id, describedBy: error || hint ? msgId : undefined, invalid: Boolean(error) })}
      {error ? (
        <p id={msgId} role="alert" className="text-[11px] font-semibold text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="text-[11px] text-ink-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function GlassInput({
  className,
  icon,
  invalid,
  ...props
}: ComponentProps<"input"> & { icon?: ReactNode; invalid?: boolean }) {
  if (!icon) {
    return <input aria-invalid={invalid || undefined} className={cn(CONTROL, className)} {...props} />;
  }
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">
        {icon}
      </span>
      <input aria-invalid={invalid || undefined} className={cn(CONTROL, "pl-9", className)} {...props} />
    </div>
  );
}

export function GlassSelect({
  className,
  invalid,
  children,
  ...props
}: ComponentProps<"select"> & { invalid?: boolean }) {
  return (
    <div className="relative">
      <select
        aria-invalid={invalid || undefined}
        className={cn(CONTROL, "cursor-pointer appearance-none pr-8", className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
    </div>
  );
}

export function GlassTextarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(CONTROL, "min-h-24 leading-relaxed font-medium", className)} {...props} />;
}
