"use client";

import { useState, type ReactNode } from "react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassTextarea } from "@/components/ui/field";
import { GlassModal } from "@/components/ui/modal";
import type { PlatformActionResult } from "@/modules/platform-admin/guards";

/**
 * Botão de uma acção sensível do backoffice: abre uma janela com o motivo (obrigatório, fica na auditoria) e
 * só depois chama a acção do servidor, que volta a verificar a permissão.
 */
export function ReasonAction({
  label,
  title,
  text,
  confirmLabel,
  danger = false,
  run,
  onDone,
}: {
  label: string;
  title: string;
  text: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  run: (reason: string) => Promise<PlatformActionResult<string | undefined>>;
  /**
   * Quem mostra a mensagem do fim. Útil quando o botão desaparece depois da acção (por exemplo, retirar a única
   * chave): a mensagem fica onde continua à vista em vez de desaparecer com o botão.
   */
  onDone?: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function confirm() {
    setLoading(true);
    setError(null);
    const result = await run(reason);
    setLoading(false);
    if (!result.ok) return setError(result.error);
    setOpen(false);
    setReason("");
    if (onDone) onDone(result.value ?? "Feito.");
    else setDone(result.value ?? "Feito.");
  }

  return (
    <>
      <GlassButton size="sm" variant={danger ? "danger" : "glass"} onClick={() => { setOpen(true); setDone(null); }}>
        {label}
      </GlassButton>
      {done && (
        <span role="status" className="text-xs font-semibold text-success-ink">
          {done}
        </span>
      )}
      <GlassModal
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={title}
        footer={
          <>
            <GlassButton onClick={() => setOpen(false)}>Cancelar</GlassButton>
            <GlassButton variant={danger ? "danger" : "accent"} loading={loading} onClick={confirm}>
              {confirmLabel}
            </GlassButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="text-xs leading-relaxed text-ink-muted">{text}</div>
          <Field label="Motivo">
            {({ id }) => <GlassTextarea id={id} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Interno. Fica no registo de auditoria." />}
          </Field>
          {error && (
            <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
              {error}
            </p>
          )}
        </div>
      </GlassModal>
    </>
  );
}

/** Nota interna: caixa de texto e botão. As notas não se editam nem se apagam. */
export function NoteForm({ add }: { add: (body: string) => Promise<PlatformActionResult<string | undefined>> }) {
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setLoading(true);
        setError(null);
        const result = await add(body);
        setLoading(false);
        if (!result.ok) return setError(result.error);
        setBody("");
      }}
    >
      <Field label="Nova nota interna">
        {({ id }) => <GlassTextarea id={id} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} placeholder="O cliente nunca vê as notas." />}
      </Field>
      {error && (
        <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <GlassButton type="submit" size="sm" variant="accent" loading={loading} className="self-start">
        Guardar a nota
      </GlassButton>
    </form>
  );
}
