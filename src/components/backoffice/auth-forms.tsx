"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import { AuthForm, AuthNotice } from "@/components/auth/auth-form";
import { useCaptcha, type CaptchaConfig } from "@/components/auth/captcha";
import { Field, GlassInput } from "@/components/ui/field";
import { looksLikeEmail } from "@/modules/identity/messages";
import { platformAuthClient } from "@/modules/platform-admin/auth-client";
import { PLATFORM_PASSWORD_HINT, platformAuthErrorMessage, platformPasswordProblem } from "@/modules/platform-admin/messages";

/**
 * Formulários de conta da equipa (backoffice, D-33). Falam só com `/api/platform-auth`. Não há registo nem
 * «confiar neste dispositivo»: o código da aplicação pede-se em cada entrada.
 */
export function PlatformSignInForm({ captchaConfig, notice }: { captchaConfig: CaptchaConfig; notice: string | null }) {
  const router = useRouter();
  const captcha = useCaptcha(captchaConfig);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!looksLikeEmail(email) || !password) return setError("Escreva o seu email e a senha.");
    if (captcha.waiting) return setError("Espere pela verificação de segurança e tente outra vez.");
    setLoading(true);
    setError(null);
    const { data, error: failure } = await platformAuthClient.signIn.email({ email: email.trim(), password, fetchOptions: captcha.fetchOptions });
    if (failure) {
      captcha.reset();
      setLoading(false);
      return setError(platformAuthErrorMessage(failure));
    }
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      router.push("/backoffice/entrar/dois-passos");
      return;
    }
    // Sem 2FA activo, a guarda leva à activação antes de qualquer página.
    router.push("/backoffice");
    router.refresh();
  }

  return (
    <AuthForm
      title="Backoffice"
      description="Área da equipa do VN INVOICE. Entre com a conta da equipa, que é diferente da conta de cliente."
      submitLabel="Entrar"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      notice={
        notice && !error ? (
          <p role="status" className="rounded-control bg-amber-50/85 px-3 py-2 text-xs font-semibold text-amber-900">
            {notice}
          </p>
        ) : undefined
      }
      footer={
        <Link href="/backoffice/definir-senha" className="font-bold text-primary hover:underline">
          Esqueceu a senha ou recebeu um convite?
        </Link>
      }
    >
      <Field label="Email">
        {({ id }) => (
          <GlassInput id={id} type="email" autoComplete="username" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      <Field label="Senha">
        {({ id }) => (
          <GlassInput
            id={id}
            type="password"
            autoComplete="current-password"
            icon={<Lock className="size-4" />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      {captcha.element}
    </AuthForm>
  );
}

export function PlatformTwoFactorForm() {
  const router = useRouter();
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");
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
      ? await platformAuthClient.twoFactor.verifyBackupCode({ code: value })
      : await platformAuthClient.twoFactor.verifyTotp({ code: value });
    if (failure) {
      setLoading(false);
      return setError(platformAuthErrorMessage(failure));
    }
    router.push("/backoffice");
    router.refresh();
  }

  return (
    <AuthForm
      title="Verificação em dois passos"
      description={
        useBackup
          ? "Escreva um dos códigos de recuperação que guardou quando activou a verificação. Cada código só serve uma vez."
          : "Abra a aplicação autenticadora e escreva o código de 6 números do VN INVOICE Backoffice."
      }
      submitLabel="Confirmar"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={
        <Link href="/backoffice/entrar" className="font-bold text-primary hover:underline">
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

/** Pedir o link (convite expirado ou senha esquecida). A resposta é sempre a mesma: não revela contas. */
export function PlatformRequestLinkForm({ captchaConfig }: { captchaConfig: CaptchaConfig }) {
  const captcha = useCaptcha(captchaConfig);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!looksLikeEmail(email)) return setError("Escreva o email da sua conta da equipa.");
    if (captcha.waiting) return setError("Espere pela verificação de segurança e tente outra vez.");
    setLoading(true);
    setError(null);
    const { error: failure } = await platformAuthClient.requestPasswordReset({
      email: email.trim(),
      redirectTo: "/backoffice/definir-senha",
      fetchOptions: captcha.fetchOptions,
    });
    setLoading(false);
    if (failure) {
      captcha.reset();
      return setError(platformAuthErrorMessage(failure));
    }
    setSent(true);
  }

  if (sent) {
    return (
      <AuthNotice title="Veja o seu email">
        Se este email for de uma conta activa da equipa, vai receber um link para definir a senha. O link vale 24 horas e só
        pode ser usado uma vez.
      </AuthNotice>
    );
  }
  return (
    <AuthForm
      title="Definir a senha"
      description="Escreva o email da sua conta da equipa. Enviamos um link para definir uma senha nova."
      submitLabel="Enviar o link"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={
        <Link href="/backoffice/entrar" className="font-bold text-primary hover:underline">
          Voltar a entrar
        </Link>
      }
    >
      <Field label="Email">
        {({ id }) => (
          <GlassInput id={id} type="email" autoComplete="username" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      {captcha.element}
    </AuthForm>
  );
}

export function PlatformSetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = platformPasswordProblem(password);
    if (problem) return setError(problem);
    if (password !== confirm) return setError("As duas senhas não são iguais.");
    setLoading(true);
    setError(null);
    const { error: failure } = await platformAuthClient.resetPassword({ newPassword: password, token });
    setLoading(false);
    if (failure) return setError(platformAuthErrorMessage(failure));
    setDone(true);
  }

  if (done) {
    return (
      <AuthNotice title="Senha definida">
        Já pode entrar.{" "}
        <Link href="/backoffice/entrar" className="font-bold text-primary hover:underline">
          Ir para a entrada
        </Link>
      </AuthNotice>
    );
  }
  return (
    <AuthForm title="Escolha a sua senha" description={PLATFORM_PASSWORD_HINT} submitLabel="Guardar a senha" loading={loading} error={error} onSubmit={onSubmit}>
      <Field label="Senha nova">
        {({ id }) => (
          <GlassInput id={id} type="password" autoComplete="new-password" icon={<Lock className="size-4" />} value={password} onChange={(e) => setPassword(e.target.value)} />
        )}
      </Field>
      <Field label="Repita a senha">
        {({ id }) => (
          <GlassInput id={id} type="password" autoComplete="new-password" icon={<Lock className="size-4" />} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        )}
      </Field>
    </AuthForm>
  );
}
