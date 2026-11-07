import type { Metadata } from "next";
import { RequestPasswordResetForm } from "@/components/auth/password-forms";
import { isEmailConfigured } from "@/modules/communications/email/sender";
import { loadTurnstileConfig, publicTurnstile } from "@/modules/identity/turnstile-config";
import { publicPage } from "@/lib/seo";

export const metadata: Metadata = publicPage({
  path: "/recuperar-senha",
  title: "Recuperar a senha",
  description: "Esqueceu a senha do VN INVOICE? Indique o email da sua conta e enviamos um link para criar uma nova.",
});

export default function Page() {
  return (
    <RequestPasswordResetForm
      emailReady={isEmailConfigured(process.env)}
      captchaConfig={publicTurnstile(loadTurnstileConfig(process.env))}
    />
  );
}
