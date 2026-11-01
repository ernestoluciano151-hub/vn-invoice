"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Lock, Mail, User } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, looksLikeEmail, MIN_PASSWORD_LENGTH, passwordProblem } from "@/modules/identity/messages";
import { AuthForm, AuthNotice } from "./auth-form";

export function SignUpForm({ emailReady }: { emailReady: boolean }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) return setError("Escreva o seu nome.");
    if (!looksLikeEmail(email)) return setError("Este email não parece válido.");
    const problem = passwordProblem(password, confirmation);
    if (problem) return setError(problem);

    setLoading(true);
    setError(null);
    const { error: failure } = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
      // Depois de confirmar o email, a pessoa entra e cria a empresa.
      callbackURL: "/criar-empresa",
    });
    setLoading(false);
    if (failure) return setError(authErrorMessage(failure));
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
    </AuthForm>
  );
}
