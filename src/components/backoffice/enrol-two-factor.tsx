"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Copy, Lock, ShieldCheck } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput } from "@/components/ui/field";
import { GlassCard, GlassPanel } from "@/components/ui/glass-card";
import { platformAuthClient } from "@/modules/platform-admin/auth-client";
import { platformAuthErrorMessage } from "@/modules/platform-admin/messages";
import { platformTwoFactorQr } from "@/app/backoffice/actions";

type Step = { kind: "password" } | { kind: "setup"; uri: string; secret: string; backupCodes: string[] };

function readableSecret(uri: string): string {
  try {
    return (new URL(uri).searchParams.get("secret") ?? "").replace(/(.{4})/g, "$1 ").trim();
  } catch {
    return "";
  }
}

/** Activação obrigatória do 2FA antes de qualquer página do backoffice (D-33). */
export function EnrolTwoFactor({ name }: { name: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "password" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function onPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password) return setError("Escreva a sua senha.");
    setLoading(true);
    setError(null);
    const { data, error: failure } = await platformAuthClient.twoFactor.enable({ password });
    setLoading(false);
    if (failure || !data || data.method !== "totp") return setError(platformAuthErrorMessage(failure));
    setPassword("");
    setStep({ kind: "setup", uri: data.totpURI, secret: readableSecret(data.totpURI), backupCodes: data.backupCodes });
  }

  async function onCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(value)) return setError("Escreva os 6 números que aparecem na aplicação.");
    setLoading(true);
    setError(null);
    const { error: failure } = await platformAuthClient.twoFactor.verifyTotp({ code: value });
    if (failure) {
      setLoading(false);
      return setError(platformAuthErrorMessage(failure));
    }
    router.push("/backoffice");
    router.refresh();
  }

  async function copy(codes: string[]) {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <GlassCard>
      <h1 className="font-display text-xl font-bold text-ink">Active a verificação em dois passos</h1>
      <p className="mt-1 text-xs leading-relaxed text-ink-subtle">
        Olá {name}. No backoffice, além da senha, pedimos sempre um código do seu telemóvel. Sem isto não tem acesso a nenhuma página.
      </p>

      {step.kind === "password" && (
        <form onSubmit={onPassword} className="mt-5 flex flex-col gap-4" noValidate>
          <Field label="Confirme a sua senha">
            {({ id }) => (
              <GlassInput id={id} type="password" autoComplete="current-password" autoFocus icon={<Lock className="size-4" />} value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
          {error && (
            <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
              {error}
            </p>
          )}
          <GlassButton type="submit" variant="accent" size="lg" loading={loading} className="w-full">
            Continuar
          </GlassButton>
        </form>
      )}

      {step.kind === "setup" && (
        <div className="mt-5 flex flex-col gap-5 text-xs leading-relaxed text-ink-subtle">
          <div>
            <p className="font-display text-sm font-bold text-ink">Ligue a aplicação autenticadora</p>
            Use o Google Authenticator, o Microsoft Authenticator ou outra do género. Adicione uma conta nova e leia este código.
            <QrCode uri={step.uri} />
            Se a câmara não ler o código, escreva esta chave:
            <code className="mt-2 block break-all rounded-control bg-white/80 px-3 py-2 font-mono text-sm font-bold tracking-wider text-ink">{step.secret}</code>
          </div>
          <div>
            <p className="font-display text-sm font-bold text-ink">Guarde os códigos de recuperação</p>
            Servem para entrar se perder o telemóvel. Cada um só funciona uma vez e não voltam a ser mostrados.
            <GlassPanel className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 p-3 font-mono text-sm font-semibold text-ink">
              {step.backupCodes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </GlassPanel>
            <GlassButton size="sm" onClick={() => copy(step.backupCodes)} className="mt-2">
              <Copy aria-hidden className="size-3.5" />
              {copied ? "Copiados" : "Copiar os códigos"}
            </GlassButton>
          </div>
          <form onSubmit={onCode} className="flex flex-col gap-3" noValidate>
            <Field label="Código que aparece na aplicação">
              {({ id }) => (
                <GlassInput id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={7} icon={<ShieldCheck className="size-4" />} value={code} onChange={(e) => setCode(e.target.value)} />
              )}
            </Field>
            {error && (
              <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
                {error}
              </p>
            )}
            <GlassButton type="submit" variant="accent" size="lg" loading={loading} className="w-full">
              Confirmar e activar
            </GlassButton>
          </form>
        </div>
      )}
    </GlassCard>
  );
}

function QrCode({ uri }: { uri: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    platformTwoFactorQr(uri)
      .then((value) => {
        if (!active) return;
        setSrc(value);
        setFailed(!value);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [uri]);
  if (failed) return <span className="mt-2 block font-semibold text-ink">Não foi possível mostrar o código. Use a chave abaixo.</span>;
  return (
    <span className="my-3 flex size-44 items-center justify-center rounded-control bg-white p-2 shadow-sm">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL gerado no servidor, sem optimização possível
        <img src={src} alt="Código QR para ligar a aplicação autenticadora" className="size-full" />
      ) : (
        <span className="text-ink-subtle">A preparar o código…</span>
      )}
    </span>
  );
}
