"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { acceptCurrentTerms } from "@/app/app/terms-actions";
import { AuthForm } from "@/components/auth/auth-form";
import { TERMS_CHECKBOX } from "@/modules/terms/domain/terms";
import { TermsText } from "./terms-text";

/** Aceitação da versão em vigor dos Termos por quem já tem conta (D-23). */
export function AcceptTermsForm({ version }: { version: string }) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked) return setError("Para continuar, marque a caixa depois de ler os Termos e Condições.");
    setLoading(true);
    setError(null);
    const result = await acceptCurrentTerms(version);
    if (!result.ok) {
      setLoading(false);
      return setError(result.error);
    }
    router.replace("/app/dashboard");
  }

  return (
    <AuthForm
      title="Termos e Condições"
      description="Antes de continuar, leia e aceite os Termos e Condições em vigor."
      submitLabel="Aceitar e continuar"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
    >
      <div tabIndex={0} aria-label="Texto dos Termos e Condições" className="max-h-[50dvh] overflow-y-auto rounded-control border border-white/60 bg-white/50 p-3">
        <TermsText />
      </div>
      <label className="flex items-start gap-2 text-xs text-ink">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 size-4 accent-blue-600" />
        <span>{TERMS_CHECKBOX}</span>
      </label>
    </AuthForm>
  );
}
