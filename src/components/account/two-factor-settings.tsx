"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { GlassButton } from "@/components/ui/button";
import { Field, GlassInput } from "@/components/ui/field";
import { GlassCard, GlassPanel, SectionHeader } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage } from "@/modules/identity/messages";
import { twoFactorQrCode } from "@/app/app/conta/actions";

type Step =
  | { kind: "idle" }
  | { kind: "password"; intent: "enable" | "disable" | "codes" }
  | { kind: "setup"; secret: string; uri: string; backupCodes: string[] }
  | { kind: "codes"; backupCodes: string[] };

/** Chave da conta em grupos de 4, para escrever à mão na aplicação autenticadora. */
function readableSecret(uri: string): string {
  try {
    const secret = new URL(uri).searchParams.get("secret") ?? "";
    return secret.replace(/(.{4})/g, "$1 ").trim();
  } catch {
    return "";
  }
}

export function TwoFactorSettings({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function start(intent: "enable" | "disable" | "codes") {
    setPassword("");
    setError(null);
    setStep({ kind: "password", intent });
  }

  function cancel() {
    setPassword("");
    setCode("");
    setError(null);
    setStep({ kind: "idle" });
  }

  async function onPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.kind !== "password") return;
    if (!password) return setError("Escreva a sua senha.");
    setLoading(true);
    setError(null);

    if (step.intent === "enable") {
      const { data, error: failure } = await authClient.twoFactor.enable({ password });
      setLoading(false);
      if (failure || !data || data.method !== "totp") return setError(authErrorMessage(failure));
      setPassword("");
      return setStep({ kind: "setup", secret: readableSecret(data.totpURI), uri: data.totpURI, backupCodes: data.backupCodes });
    }
    if (step.intent === "codes") {
      const { data, error: failure } = await authClient.twoFactor.generateBackupCodes({ password });
      setLoading(false);
      if (failure || !data) return setError(authErrorMessage(failure));
      setPassword("");
      return setStep({ kind: "codes", backupCodes: data.backupCodes });
    }
    const { error: failure } = await authClient.twoFactor.disable({ password });
    setLoading(false);
    if (failure) return setError(authErrorMessage(failure));
    cancel();
    router.refresh();
  }

  async function onConfirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(value)) return setError("Escreva os 6 números que aparecem na aplicação.");
    setLoading(true);
    setError(null);
    const { error: failure } = await authClient.twoFactor.verifyTotp({ code: value });
    setLoading(false);
    if (failure) return setError(authErrorMessage(failure));
    cancel();
    router.refresh();
  }

  return (
    <GlassCard>
      <SectionHeader
        icon={<ShieldCheck className="size-5" />}
        title="Verificação em dois passos"
        description="Além da senha, pede um código do seu telemóvel sempre que entrar, excepto nos dispositivos em que escolher confiar."
        action={<StatusBadge tone={enabled ? "success" : "neutral"}>{enabled ? "Activa" : "Desligada"}</StatusBadge>}
      />

      <div className="mt-5">
        {step.kind === "idle" && (
          <div className="flex flex-wrap gap-2">
            {enabled ? (
              <>
                <GlassButton onClick={() => start("codes")}>
                  <KeyRound aria-hidden className="size-4" />
                  Gerar novos códigos de recuperação
                </GlassButton>
                <GlassButton variant="danger" onClick={() => start("disable")}>
                  Desligar
                </GlassButton>
              </>
            ) : (
              <GlassButton variant="accent" onClick={() => start("enable")}>
                Activar a verificação em dois passos
              </GlassButton>
            )}
          </div>
        )}

        {step.kind === "password" && (
          <form onSubmit={onPassword} className="flex max-w-sm flex-col gap-3" noValidate>
            <p className="text-xs text-ink-subtle">
              {step.intent === "enable" && "Para começar, confirme a sua senha."}
              {step.intent === "codes" && "Os códigos antigos deixam de funcionar. Confirme a sua senha."}
              {step.intent === "disable" && "A sua conta fica protegida só pela senha. Confirme a sua senha para desligar."}
            </p>
            <Field label="Senha">
              {({ id }) => (
                <GlassInput
                  id={id}
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  icon={<Lock className="size-4" />}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
            <Actions error={error} loading={loading} onCancel={cancel} submitLabel="Continuar" />
          </form>
        )}

        {step.kind === "setup" && (
          <div className="flex flex-col gap-5">
            <Block title="Ligue a aplicação autenticadora">
              Use o Google Authenticator, o Microsoft Authenticator ou outra aplicação do género. Na aplicação, adicione uma
              conta nova e leia este código com a câmara.
              <QrCode uri={step.uri} />
              Se estiver no telemóvel, toque em{" "}
              <a href={step.uri} className="font-bold text-primary hover:underline">
                abrir na aplicação
              </a>
              . Se a câmara não ler o código, escreva esta chave:
              <code className="mt-2 block break-all rounded-control bg-white/80 px-3 py-2 font-mono text-sm font-bold tracking-wider text-ink">
                {step.secret}
              </code>
            </Block>
            <BackupCodes codes={step.backupCodes} />
            <form onSubmit={onConfirmCode} className="flex max-w-sm flex-col gap-3" noValidate>
              <Field label="Código que aparece na aplicação">
                {({ id }) => (
                  <GlassInput
                    id={id}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    icon={<ShieldCheck className="size-4" />}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                )}
              </Field>
              <Actions error={error} loading={loading} onCancel={cancel} submitLabel="Confirmar e activar" />
            </form>
          </div>
        )}

        {step.kind === "codes" && (
          <div className="flex flex-col gap-4">
            <BackupCodes codes={step.backupCodes} />
            <GlassButton onClick={cancel} className="self-start">
              Já guardei os códigos
            </GlassButton>
          </div>
        )}
      </div>
    </GlassCard>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="font-display text-sm font-bold text-ink">{title}</p>
      <div className="mt-1 text-xs leading-relaxed text-ink-subtle">{children}</div>
    </div>
  );
}

function QrCode({ uri }: { uri: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    twoFactorQrCode(uri)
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

function BackupCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <Block title="Guarde os códigos de recuperação">
      Servem para entrar se perder o telemóvel. Cada um só funciona uma vez e não voltam a ser mostrados, por isso guarde-os
      num lugar seguro.
      <GlassPanel className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 p-3 font-mono text-sm font-semibold text-ink sm:grid-cols-5">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </GlassPanel>
      <GlassButton size="sm" onClick={copy} className="mt-2">
        <Copy aria-hidden className="size-3.5" />
        {copied ? "Copiados" : "Copiar os códigos"}
      </GlassButton>
    </Block>
  );
}

function Actions({ error, loading, onCancel, submitLabel }: { error: string | null; loading: boolean; onCancel: () => void; submitLabel: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="rounded-control bg-red-50/85 px-3 py-2 text-xs font-semibold text-danger-ink">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <GlassButton type="submit" variant="accent" loading={loading}>
          {submitLabel}
        </GlassButton>
        <GlassButton type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </GlassButton>
      </div>
    </>
  );
}
