"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Building2 } from "lucide-react";
import { Field, GlassInput } from "@/components/ui/field";
import { authClient } from "@/modules/identity/auth-client";
import { authErrorMessage } from "@/modules/identity/messages";
import { companySlug } from "@/modules/tenancy/domain/slug";
import { AuthForm } from "./auth-form";
import { SignOutButton } from "./sign-out-button";

export function CreateCompanyForm({ userName }: { userName: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) return setError("Escreva o nome da sua empresa.");
    setLoading(true);
    setError(null);
    const { data, error: failure } = await authClient.organization.create({ name: name.trim(), slug: companySlug(name) });
    if (failure || !data) {
      setLoading(false);
      return setError(authErrorMessage(failure));
    }
    await authClient.organization.setActive({ organizationId: data.id });
    router.push("/app/dashboard");
    router.refresh();
  }

  return (
    <AuthForm
      title={`Olá ${userName.split(" ")[0]}`}
      description="Falta só dizer-nos o nome da sua empresa. O NIF e os restantes dados ficam para as Configurações."
      submitLabel="Começar"
      loading={loading}
      error={error}
      onSubmit={onSubmit}
      footer={<SignOutButton className="text-primary hover:underline" />}
    >
      <Field label="Nome da empresa">
        {({ id }) => (
          <GlassInput id={id} autoComplete="organization" icon={<Building2 className="size-4" />} value={name} onChange={(e) => setName(e.target.value)} />
        )}
      </Field>
    </AuthForm>
  );
}
