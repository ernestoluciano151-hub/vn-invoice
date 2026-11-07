import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { connection } from "next/server";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  // Base dos endereços canónicos e das imagens de partilha (src/lib/seo.ts).
  metadataBase: new URL(SITE_URL),
  title: { default: "VN INVOICE", template: "%s · VN INVOICE" },
  description: "Versão de Negócios Invoice: facturação para empresas em Angola.",
  applicationName: "VN INVOICE",
  // Sem indexação por omissão: só as páginas públicas a abrem (src/lib/seo.ts, decisão de 05/11/2026).
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b1120", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // A CSP usa um nonce por pedido (src/proxy.ts): as páginas têm de ser geradas no pedido, não no build.
  await connection();
  return (
    <html lang="pt-AO" className={`${inter.variable} ${jakarta.variable}`}>
      <body className="liquid-mesh min-h-dvh antialiased">{children}</body>
    </html>
  );
}
