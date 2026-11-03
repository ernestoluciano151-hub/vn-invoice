"use client";

import { useState, type FormEvent } from "react";
import { CONSENT_NOTICE, CONSENT_PURPOSES, CONSENT_TEXTS, type ConsentChoices } from "@/modules/communications/domain/consent";
import Link from "next/link";
import { Lock, Mail, User } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, looksLikeEmail, MIN_PASSWORD_LENGTH, passwordProblem } from "@/modules/identity/messages";
import { AuthForm, AuthNotice } from "./auth-form";
import { useCaptcha, type CaptchaConfig } from "./captcha";

export function SignUpForm({
  afterVerification,
  emailReady,
  captchaConfig,
}: {
  afterVerification: string;
  emailReady: boolean;
  captchaConfig: CaptchaConfig;
}) {
  const captcha = useCaptcha(captchaConfig);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Caixas por marcar: só um «sim» explícito conta (doc. 05 §6).
  const [consents, setConsents] = useState<ConsentChoices>({ commercial: false, newsletter: false });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) return setError("Escreva o seu nome.");
    if (!looksLikeEmail(email)) return setError("Este email não parece válido.");
    const problem = passwordProblem(password, confirmation);
    if (problem) return setError(problem);
    if (captcha.waiting) return setError("Espere pela verificação de segurança e tente outra vez.");

    setLoading(true);
    setError(null);
    const { error: failure } = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
      // Depois de confirmar o email, a pessoa entra e cria a empresa (ou volta ao convite).
      callbackURL: afterVerification,
      // Campo nosso, lido no servidor depois do registo (o Better Auth ignora-o).
      ...({ consents } as Record<string, unknown>),
      fetchOptions: captcha.fetchOptions,
    });
    setLoading(false);
    if (failure) {
      // O token é de uso único: depois de uma recusa, pede-se outro. Com sucesso, o formulário sai da página.
      captcha.reset();
      return setError(authErrorMessage(failure));
    }
    setSentTo(email.trim());
  }

  if (sentTo && !emailReady) {
    return (
      <AuthNotice title="A conta ficou criada">
        O envio de emails ainda não está ligado, por isso o link de confirmação para{" "}
        <strong className="text-ink">{sentTo}</strong> não saiu. Quando estiver ligado, basta entrar com o seu email e
        senha para receber um link novo.
      </AuthNotice>
    );
  }

  if (sentTo) {
    return (
      <AuthNotice title="Veja o seu email">
        Enviámos um link para <strong className="text-ink">{sentTo}</strong>. Abra-o para confirmar a conta e criar a sua
        empresa. Se não o encontrar, procure também no spam.
      </AuthNotice>
    );
  }

  return (
    <AuthForm
      title="Criar conta"
      description="30 dias para experimentar, sem cartão e sem compromisso."
      submitLabel="Criar conta"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={
        <>
          Já tem conta?{" "}
          <Link href="/entrar" className="font-bold text-primary hover:underline">
            Entrar
          </Link>
        </>
      }
    >
      <Field label="Nome">
        {({ id }) => (
          <GlassInput id={id} autoComplete="name" icon={<User className="size-4" />} value={name} onChange={(e) => setName(e.target.value)} />
        )}
      </Field>
      <Field label="Email">
        {({ id }) => (
          <GlassInput id={id} type="email" autoComplete="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      <Field label="Senha" hint={`Pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`}>
        {({ id, describedBy }) => (
          <GlassInput
            id={id}
            aria-describedby={describedBy}
            type="password"
            autoComplete="new-password"
            icon={<Lock className="size-4" />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      <Field label="Repita a senha">
        {({ id }) => (
          <GlassInput
            id={id}
            type="password"
            autoComplete="new-password"
            icon={<Lock className="size-4" />}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
        )}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs font-semibold text-ink-muted">Comunicações (opcional)</legend>
        {CONSENT_PURPOSES.map((purpose) => (
          <label key={purpose} className="flex items-start gap-2 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={consents[purpose]}
              onChange={(e) => setConsents((c) => ({ ...c, [purpose]: e.target.checked }))}
              className="mt-0.5 size-4 accent-blue-600"
            />
            <span>{CONSENT_TEXTS[purpose]}</span>
          </label>
        ))}
        <p className="text-[11px] leading-relaxed text-ink-subtle">{CONSENT_NOTICE}</p>
      </fieldset>
      {captcha.element}
    </AuthForm>
  );
}
