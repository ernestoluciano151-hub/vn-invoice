"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassTextarea } from "@/components/ui/field";
import { GlassModal } from "@/components/ui/modal";
import { validateReason } from "@/modules/documents/domain/lifecycle";

/**
 * Pede o motivo antes de apagar ou anular. O motivo fica no histórico,
 * por isso não se aceita em branco.
 */
export function ReasonDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  placeholder,
}: {
  open: boolean;
  onClose: () => void;
  /** Devolve false se a acção falhou (o diálogo fica aberto). */
  onConfirm: (reason: string) => Promise<boolean>;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  placeholder?: string;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  // O <dialog> só abre depois de montar, por isso o foco vai para o campo a seguir.
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  function close() {
    setReason("");
    setError(null);
    onClose();
  }

  async function confirm() {
    const invalid = validateReason(reason);
    if (invalid) {
      setError(invalid);
      field.current?.focus();
      return;
    }
    setBusy(true);
    const done = await onConfirm(reason.trim());
    setBusy(false);
    if (done) {
      setReason("");
      setError(null);
    }
  }

  return (
    <GlassModal
      open={open}
      onClose={close}
      size="sm"
      title={title}
      footer={
        <>
          <GlassButton onClick={close}>Voltar</GlassButton>
          <GlassButton variant="dark" onClick={confirm} loading={busy}>
            {confirmLabel}
          </GlassButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-xs leading-relaxed text-ink-muted">{description}</div>
        <Field label="Motivo" error={error ?? undefined}>
          {({ id, describedBy, invalid }) => (
            <GlassTextarea
              ref={field}
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              value={reason}
              maxLength={300}
              placeholder={placeholder}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
            />
          )}
        </Field>
      </div>
    </GlassModal>
  );
}
