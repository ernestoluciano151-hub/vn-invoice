import type { Metadata } from "next";
import { RequestPasswordResetForm } from "@/components/auth/password-forms";
import { isEmailConfigured } from "@/modules/communications/email/sender";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";

export const metadata: Metadata = { title: "Recuperar a senha" };

export default function Page() {
  return (
    <RequestPasswordResetForm
      emailReady={isEmailConfigured(process.env)}
      captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))}
    />
  );
}
