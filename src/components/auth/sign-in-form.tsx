"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Mail } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, looksLikeEmail } from "@/modules/identity/messages";
import { AuthForm } from "./auth-form";
import { useCaptcha, type CaptchaConfig } from "./captcha";

export function SignInForm({ returnTo, captchaConfig }: { returnTo: string; captchaConfig: CaptchaConfig }) {
  const router = useRouter();
  const captcha = useCaptcha(captchaConfig);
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
    if (captcha.waiting) {
      setError("Espere pela verificação de segurança e tente outra vez.");
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: failure } = await authClient.signIn.email({
      email: email.trim(),
      password,
      fetchOptions: captcha.fetchOptions,
    });
    if (failure) {
      // O token é de uso único: depois de uma recusa, pede-se outro. Com sucesso, o formulário sai da página.
      captcha.reset();
      setLoading(false);
      setError(authErrorMessage(failure));
      return;
    }
    // Conta com verificação em dois passos: falta o código da aplicação autenticadora.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      router.push(`/entrar/dois-passos?voltar=${encodeURIComponent(returnTo)}`);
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
      {captcha.element}
    </AuthForm>
  );
}
