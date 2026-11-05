import type { Metadata } from "next";

// Backoffice da equipa da plataforma (doc. 03, D-33). Só existe no endereço do backoffice (proxy e guardas).
export const metadata: Metadata = {
  title: { default: "Backoffice", template: "%s · Backoffice VN INVOICE" },
  robots: { index: false, follow: false },
};

export default function BackofficeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
