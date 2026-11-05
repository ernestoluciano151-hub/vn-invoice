import type { Metadata } from "next";
import { RequestPasswordResetForm } from "@/components/auth/password-forms";
import { isEmailConfigured } from "@/modules/communications/email/sender";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { indexable } from "@/lib/seo";

export const metadata: Metadata = { title: "Recuperar a senha", ...indexable() };

export default function Page() {
  return (
    <RequestPasswordResetForm
      emailReady={isEmailConfigured(process.env)}
      captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))}
    />
  );
}
