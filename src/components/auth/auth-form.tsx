"use client";

import type { FormEvent, ReactNode } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";

/** Moldura comum dos formulários de conta: título, texto curto, erro e botão principal. */
export function AuthForm({
  title,
  description,
  submitLabel,
  loading,
  error,
  onSubmit,
  children,
  footer,
  submitDisabled = false,
  notice,
}: {
  title: string;
  description?: ReactNode;
  submitLabel: string;
  loading: boolean;
  error: string | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Botão apagado até o formulário estar completo (ex.: registo sem os Termos aceites). */
  submitDisabled?: boolean;
  /** Aviso no lugar do erro, com acções (ex.: a conta já existe, entrar nela). */
  notice?: ReactNode;
}) {
  return (
    <GlassCard>
      <h1 className="font-display text-xl font-bold text-ink">{title}</h1>
      {description && <p className="mt-1 text-xs leading-relaxed text-ink-subtle">{description}</p>}
      <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
        {children}
        {notice}
        {!notice && error && (
          <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
            {error}
          </p>
        )}
        <GlassButton type="submit" variant="accent" size="lg" loading={loading} disabled={submitDisabled} className="w-full">
          {submitLabel}
        </GlassButton>
      </form>
      {footer && <div className="mt-5 text-center text-xs text-ink-subtle">{footer}</div>}
    </GlassCard>
  );
}

/** Mensagem final de um passo (ex.: «veja o seu email»). */
export function AuthNotice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <GlassCard role="status">
      <h1 className="font-display text-xl font-bold text-ink">{title}</h1>
      <div className="mt-2 text-xs leading-relaxed text-ink-subtle">{children}</div>
    </GlassCard>
  );
}
