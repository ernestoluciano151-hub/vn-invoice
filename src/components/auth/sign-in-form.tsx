"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Mail } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, looksLikeEmail } from "@/modules/identity/messages";
import { AuthForm } from "./auth-form";

export function SignInForm({ returnTo }: { returnTo: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!looksLikeEmail(email) || !password) {
      setError("Escreva o seu email e a senha.");
      return;
    }
    setLoading(true);
    setError(null);
    const { error: failure } = await authClient.signIn.email({ email: email.trim(), password });
    setLoading(false);
    if (failure) {
      setError(authErrorMessage(failure));
      return;
    }
    router.push(returnTo);
    router.refresh();
  }

  return (
    <AuthForm
      title="Entrar"
      description="Bem-vindo de volta. Entre para continuar a facturar."
      submitLabel="Entrar"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={
        <>
          Ainda não tem conta?{" "}
          <Link href="/registar" className="font-bold text-primary hover:underline">
            Criar conta
          </Link>
        </>
      }
    >
      <Field label="Email">
        {({ id, describedBy }) => (
          <GlassInput
            id={id}
            aria-describedby={describedBy}
            type="email"
            autoComplete="email"
            icon={<Mail className="size-4" />}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Field label="Senha">
        {({ id, describedBy }) => (
          <GlassInput
            id={id}
            aria-describedby={describedBy}
            type="password"
            autoComplete="current-password"
            icon={<Lock className="size-4" />}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      <Link href="/recuperar-senha" className="-mt-2 self-end text-xs font-semibold text-primary hover:underline">
        Esqueceu a senha?
      </Link>
    </AuthForm>
  );
}
