"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { GlassButton } from "./button";

/**
 * Modal baseado em <dialog> nativo: focus trap, Escape e inert do fundo
 * vêm do browser, sem bibliotecas.
 */
export function GlassModal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const width = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" }[size];

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // clique no backdrop
      }}
      className={cn(
        "m-auto w-[calc(100%-1.5rem)] bg-transparent p-0 text-ink open:animate-fade-up",
        "max-h-[calc(100dvh-1.5rem)]",
        width,
      )}
    >
      {open && (
        <div className={cn("glass flex max-h-[calc(100dvh-1.5rem)] flex-col rounded-glass", className)}>
          <header className="flex items-start justify-between gap-4 border-b border-white/60 px-5 py-4">
            <div>
              <h2 id={titleId} className="font-display text-base font-bold">
                {title}
              </h2>
              {description && <div className="mt-0.5 text-xs text-ink-subtle">{description}</div>}
            </div>
            <GlassButton size="icon" variant="ghost" onClick={onClose} aria-label="Fechar">
              <X className="size-4" />
            </GlassButton>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <footer className="flex flex-wrap justify-end gap-2 border-t border-white/60 px-5 py-3">{footer}</footer>
          )}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "accent",
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "accent" | "dark";
  loading?: boolean;
}) {
  return (
    <GlassModal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <GlassButton onClick={onClose}>{cancelLabel}</GlassButton>
          <GlassButton variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </GlassButton>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-ink-muted">{description}</div>
    </GlassModal>
  );
}
