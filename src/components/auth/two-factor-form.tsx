"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, ShieldCheck } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage } from "@/modules/identity/messages";
import { AuthForm } from "./auth-form";

/** Segundo passo do login: código da aplicação autenticadora ou um código de recuperação. */
export function TwoFactorForm({ returnTo }: { returnTo: string }) {
  const router = useRouter();
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.replace(/\s/g, "");
    if (!useBackup && !/^\d{6}$/.test(value)) return setError("Escreva os 6 números que aparecem na aplicação.");
    if (useBackup && value.length < 6) return setError("Escreva um dos seus códigos de recuperação.");

    setLoading(true);
    setError(null);
    const { error: failure } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code: value, trustDevice })
      : await authClient.twoFactor.verifyTotp({ code: value, trustDevice });
    if (failure) {
      setLoading(false);
      return setError(authErrorMessage(failure));
    }
    router.push(returnTo);
    router.refresh();
  }

  return (
    <AuthForm
      title="Verificação em dois passos"
      description={
        useBackup
          ? "Escreva um dos códigos de recuperação que guardou quando activou a verificação. Cada código só serve uma vez."
          : "Abra a aplicação autenticadora no telemóvel e escreva o código de 6 números do VN INVOICE."
      }
      submitLabel="Confirmar"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={
        <Link href="/entrar" className="font-bold text-primary hover:underline">
          Voltar a entrar
        </Link>
      }
    >
      <Field label={useBackup ? "Código de recuperação" : "Código"}>
        {({ id }) => (
          <GlassInput
            id={id}
            inputMode={useBackup ? "text" : "numeric"}
            autoComplete="one-time-code"
            autoFocus
            maxLength={useBackup ? 32 : 7}
            icon={useBackup ? <KeyRound className="size-4" /> : <ShieldCheck className="size-4" />}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
      </Field>
      <label className="flex items-start gap-2 text-xs text-ink-muted">
        <input
          type="checkbox"
          checked={trustDevice}
          onChange={(e) => setTrustDevice(e.target.checked)}
          className="mt-0.5 size-4 accent-blue-600"
        />
        <span>Confiar neste dispositivo durante 30 dias. Só num computador ou telemóvel que seja seu.</span>
      </label>
      <button
        type="button"
        onClick={() => {
          setUseBackup((v) => !v);
          setCode("");
          setError(null);
        }}
        className="focus-ring self-start text-xs font-semibold text-primary hover:underline"
      >
        {useBackup ? "Usar o código da aplicação" : "Não tem o telemóvel? Use um código de recuperação"}
      </button>
    </AuthForm>
  );
}
