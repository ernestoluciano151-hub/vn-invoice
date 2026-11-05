"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Lock, Mail } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, looksLikeEmail, MAX_PASSWORD_LENGTH, PASSWORD_LENGTH_HINT, passwordProblem } from "@/modules/identity/messages";
import { PasswordStrengthMeter } from "./password-strength-meter";
import { AuthForm, AuthNotice } from "./auth-form";
import { useCaptcha, type CaptchaConfig } from "./captcha";

const BACK_TO_SIGN_IN = (
  <Link href="/entrar" className="font-bold text-primary hover:underline">
    Voltar a entrar
  </Link>
);

export function RequestPasswordResetForm({ emailReady, captchaConfig }: { emailReady: boolean; captchaConfig: CaptchaConfig }) {
  const captcha = useCaptcha(captchaConfig);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!looksLikeEmail(email)) return setError("Este email não parece válido.");
    if (captcha.waiting) return setError("Espere pela verificação de segurança e tente outra vez.");
    setLoading(true);
    setError(null);
    const { error: failure } = await authClient.requestPasswordReset({
      email: email.trim(),
      redirectTo: "/nova-senha",
      fetchOptions: captcha.fetchOptions,
    });
    setLoading(false);
    // Só limites de tentativas e a verificação de segurança aparecem como erro: nunca se revela se o email tem conta.
    if (failure?.status === 429 || failure?.status === 400 || failure?.status === 403) {
      // O token é de uso único: depois de uma recusa, pede-se outro. Com sucesso, o formulário sai da página.
      captcha.reset();
      return setError(authErrorMessage(failure));
    }
    setDone(true);
  }

  if (done && !emailReady) {
    return (
      <AuthNotice title="Ainda não conseguimos enviar">
        O envio de emails ainda não está ligado, por isso o link para a nova senha não saiu. Tente de novo mais tarde.
        <p className="mt-4">{BACK_TO_SIGN_IN}</p>
      </AuthNotice>
    );
  }

  if (done) {
    return (
      <AuthNotice title="Veja o seu email">
        Se houver uma conta com este email, vai receber um link para definir uma nova senha. O link vale durante pouco tempo.
        <p className="mt-4">{BACK_TO_SIGN_IN}</p>
      </AuthNotice>
    );
  }

  return (
    <AuthForm
      title="Recuperar a senha"
      description="Diga-nos o email da sua conta e enviamos um link para criar uma senha nova."
      submitLabel="Enviar link"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={BACK_TO_SIGN_IN}
    >
      <Field label="Email">
        {({ id }) => (
          <GlassInput id={id} type="email" autoComplete="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      {captcha.element}
    </AuthForm>
  );
}

export function ResetPasswordForm({ token }: { token: string | null }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <AuthNotice title="Este link já não é válido">
        Os links para mudar a senha só funcionam uma vez e durante pouco tempo.{" "}
        <Link href="/recuperar-senha" className="font-bold text-primary hover:underline">
          Peça um novo
        </Link>
        .
      </AuthNotice>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = passwordProblem(password, confirmation);
    if (problem) return setError(problem);
    setLoading(true);
    setError(null);
    const { error: failure } = await authClient.resetPassword({ newPassword: password, token: token! });
    setLoading(false);
    if (failure) return setError(authErrorMessage(failure));
    setDone(true);
  }

  if (done) {
    return (
      <AuthNotice title="Senha alterada">
        A sua senha nova já está activa e as outras sessões foram terminadas.
        <p className="mt-4">{BACK_TO_SIGN_IN}</p>
      </AuthNotice>
    );
  }

  return (
    <AuthForm title="Definir nova senha" submitLabel="Guardar senha" loading={loading} error={error} onSubmit={onSubmit}>
      <Field label="Nova senha" hint={PASSWORD_LENGTH_HINT}>
        {({ id, describedBy }) => (
          <GlassInput
            id={id}
            aria-describedby={describedBy}
            type="password"
            autoComplete="new-password"
            maxLength={MAX_PASSWORD_LENGTH}
            icon={<Lock className="size-4" />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      <PasswordStrengthMeter password={password} />
      <Field label="Repita a senha">
        {({ id }) => (
          <GlassInput
            id={id}
            type="password"
            autoComplete="new-password"
            maxLength={MAX_PASSWORD_LENGTH}
            icon={<Lock className="size-4" />}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
        )}
      </Field>
    </AuthForm>
  );
}
