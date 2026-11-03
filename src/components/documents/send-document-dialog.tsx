"use client";

import { useEffect, useRef, useState } from "react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput, GlassTextarea } from "@/components/ui/field";
import { GlassModal } from "@/components/ui/modal";
import { sendDocumentByEmail, type SendDocumentResult } from "@/app/app/document-actions";
import { looksLikeEmail } from "@/modules/identity/messages";

/**
 * Envia o PDF original ao cliente. O endereço vem da ficha do cliente e pode mudar-se; a mensagem é
 * opcional. O servidor confirma a permissão e o estado do documento.
 */
export function SendDocumentDialog({
  open,
  onClose,
  onSent,
  documentId,
  title,
  defaultTo,
}: {
  open: boolean;
  onClose: () => void;
  onSent: (result: SendDocumentResult) => void;
  documentId: string;
  title: string;
  defaultTo: string;
}) {
  const [to, setTo] = useState(defaultTo);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  function close() {
    setError(null);
    onClose();
  }

  async function send() {
    if (!looksLikeEmail(to.trim())) {
      setError("Este email não parece válido.");
      field.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await sendDocumentByEmail({ documentId, to: to.trim(), message });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setMessage("");
    onSent(result.value);
  }

  return (
    <GlassModal
      open={open}
      onClose={close}
      size="sm"
      title="Enviar por email"
      footer={
        <>
          <GlassButton onClick={close}>Voltar</GlassButton>
          <GlassButton variant="dark" onClick={send} loading={busy}>
            Enviar
          </GlassButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs leading-relaxed text-ink-muted">
          Vai o PDF original da {title}, tal como ficou na emissão. Se o cliente responder, a resposta chega ao email da empresa.
        </p>
        <Field label="Para" error={error ?? undefined}>
          {({ id, describedBy, invalid }) => (
            <GlassInput
              ref={field}
              id={id}
              type="email"
              autoComplete="email"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                if (error) setError(null);
              }}
            />
          )}
        </Field>
        <Field label="Mensagem (opcional)">
          {({ id }) => <GlassTextarea id={id} value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
      </div>
    </GlassModal>
  );
}
