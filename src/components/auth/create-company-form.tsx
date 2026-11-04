"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2, FileText } from "lucide-react";
import { setCompanyTaxId } from "@/app/(auth)/criar-empresa/actions";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage, EXISTING_ACCOUNT_CODES } from "@/modules/identity/messages";
import { companyTaxIdProblem } from "@/modules/company/domain/tax-id";
import { companySlug } from "@/modules/tenancy/domain/slug";
import { AuthForm } from "./auth-form";
import { ExistingAccountNotice } from "./existing-account-notice";
import { SignOutButton } from "./sign-out-button";

/** Primeira empresa: o nome e o NIF do registo (D-26), que se pode corrigir aqui antes de a empresa nascer. */
export function CreateCompanyForm({ userName, signupTaxId }: { userName: string; signupTaxId: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState(signupTaxId ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExisting(null);
    if (name.trim().length < 2) return setError("Escreva o nome da sua empresa.");
    const taxIdError = companyTaxIdProblem(taxId);
    if (taxIdError) return setError(taxIdError);
    setLoading(true);
    setError(null);
    const prepared = await setCompanyTaxId(taxId);
    if (!prepared.ok) {
      setLoading(false);
      if (prepared.code && EXISTING_ACCOUNT_CODES.has(prepared.code)) return setExisting(prepared.error);
      return setError(prepared.error);
    }
    const { data, error: failure } = await authClient.organization.create({ name: name.trim(), slug: companySlug(name) });
    if (failure || !data) {
      setLoading(false);
      if (failure?.code && EXISTING_ACCOUNT_CODES.has(failure.code)) return setExisting(authErrorMessage(failure));
      return setError(authErrorMessage(failure));
    }
    await authClient.organization.setActive({ organizationId: data.id });
    router.push("/app/dashboard");
    router.refresh();
  }

  return (
    <AuthForm
      title={`Olá ${userName.split(" ")[0]}`}
      description="Falta só o nome da sua empresa. Os restantes dados ficam para as Configurações."
      submitLabel="Começar"
      loading={loading}
      error={error}
      notice={
        existing && (
          // Para entrar na outra conta é preciso sair desta primeiro.
          <ExistingAccountNotice
            message={existing}
            action={<SignOutButton label="Entrar na conta existente" className="text-xs text-primary hover:underline" />}
          />
        )
      }
      onSubmit={onSubmit}
      submitDisabled={name.trim() === "" || taxId.trim() === ""}
      footer={<SignOutButton className="text-primary hover:underline" />}
    >
      <Field label="Nome da empresa">
        {({ id }) => (
          <GlassInput id={id} autoComplete="organization" icon={<Building2 className="size-4" />} value={name} onChange={(e) => setName(e.target.value)} />
        )}
      </Field>
      <Field label="NIF" hint={signupTaxId ? "O NIF que indicou ao criar a conta. Corrija-o se estiver errado." : undefined}>
        {({ id, describedBy }) => (
          <GlassInput
            id={id}
            aria-describedby={describedBy}
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={50}
            icon={<FileText className="size-4" />}
            value={taxId}
            onChange={(e) => setTaxId(e.target.value)}
          />
        )}
      </Field>
    </AuthForm>
  );
}
