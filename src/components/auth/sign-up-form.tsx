"use client";

import { useState, type FormEvent } from "react";
import { CONSENT_PURPOSES, CONSENT_TEXTS, type ConsentChoices } from "@/modules/communications/domain/consent";
import { TERMS_CHECKBOX, TERMS_REQUIRED, TERMS_VERSION } from "@/modules/terms/domain/terms";
import Link from "next/link";
import { Building2, Lock, Mail, User } from "lucide-react";
import { companyTaxIdProblem } from "@/modules/company/domain/tax-id";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, EXISTING_ACCOUNT_CODES, looksLikeEmail, MAX_PASSWORD_LENGTH, PASSWORD_LENGTH_HINT, passwordProblem } from "@/modules/identity/messages";
import { TermsDialogLink } from "@/components/terms/terms-dialog";
import { PasswordStrengthMeter } from "./password-strength-meter";
import { AuthForm, AuthNotice } from "./auth-form";
import { ExistingAccountNotice } from "./existing-account-notice";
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
  // Quem vem por convite entra numa empresa que já existe: não indica NIF (D-26). O servidor confirma o convite.
  const invitationId = /^\/convite\/([^/?#]+)/.exec(afterVerification)?.[1] ?? null;
  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState("");
  // Email ou NIF que já têm conta: aviso com o caminho para entrar nela.
  const [existing, setExisting] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Caixas por marcar: só um «sim» explícito conta (doc. 05 §6).
  const [consents, setConsents] = useState<ConsentChoices>({ commercial: false, newsletter: false });
  // Obrigatória (D-23): o servidor recusa o registo sem ela.
  const [acceptTerms, setAcceptTerms] = useState(false);
  // O botão só acende com tudo o que é obrigatório preenchido e os Termos aceites.
  const complete =
    name.trim() !== "" && (invitationId !== null || taxId.trim() !== "") && email.trim() !== "" && password !== "" && confirmation !== "" && acceptTerms;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExisting(null);
    if (name.trim().length < 2) return setError("Escreva o seu nome.");
    const taxIdError = invitationId ? null : companyTaxIdProblem(taxId);
    if (taxIdError) return setError(taxIdError);
    if (!looksLikeEmail(email)) return setError("Este email não parece válido.");
    const problem = passwordProblem(password, confirmation);
    if (problem) return setError(problem);
    if (!acceptTerms) return setError(TERMS_REQUIRED);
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
      ...({ consents, acceptTerms: TERMS_VERSION, ...(invitationId ? { invitationId } : { taxId: taxId.trim() }) } as Record<string, unknown>),
      fetchOptions: captcha.fetchOptions,
    });
    setLoading(false);
    if (failure) {
      // O token é de uso único: depois de uma recusa, pede-se outro. Com sucesso, o formulário sai da página.
      captcha.reset();
      if (failure.code && EXISTING_ACCOUNT_CODES.has(failure.code)) {
        setError(null);
        return setExisting(authErrorMessage(failure));
      }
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
      description="30 dias para experimentar, sem compromisso. Facturar bem mantém o seu negócio em dia."
      submitLabel="Criar conta"
      loading={loading}
      error={error}
      notice={existing && <ExistingAccountNotice message={existing} />}
      onSubmit={onSubmit}
      submitDisabled={!complete}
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
      {!invitationId && (
        <Field label="NIF" hint="O da empresa, ou o seu se trabalha em nome próprio. Cada NIF tem uma só conta.">
          {({ id, describedBy }) => (
            <GlassInput
              id={id}
              aria-describedby={describedBy}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={50}
              icon={<Building2 className="size-4" />}
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
            />
          )}
        </Field>
      )}
      <Field label="Email">
        {({ id }) => (
          <GlassInput id={id} type="email" autoComplete="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      <Field label="Senha" hint={PASSWORD_LENGTH_HINT}>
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
      <div className="flex flex-col gap-1 text-xs text-ink">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            required
            checked={acceptTerms}
            onChange={(e) => setAcceptTerms(e.target.checked)}
            className="mt-0.5 size-4 accent-blue-600"
          />
          <span>{TERMS_CHECKBOX}</span>
        </label>
        <span className="pl-6">
          <TermsDialogLink />
        </span>
      </div>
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
      </fieldset>
      {captcha.element}
    </AuthForm>
  );
}
