import type { Metadata } from "next";
import { SiteAnalytics } from "@/components/analytics/site-analytics";
import { Brand } from "@/components/layout/brand";
import { TermsText } from "@/components/terms/terms-text";
import { GlassCard } from "@/components/ui/glass-card";
import { publicPage } from "@/lib/seo";

export const metadata: Metadata = publicPage({
  path: "/termos",
  title: "Termos e Condições",
  description: "Termos e Condições do VN INVOICE, o software de facturação da Versão de Negócios para empresas em Angola.",
});

/** Página pública: quem se regista lê aqui o que aceita (D-23). */
export default function Page() {
  return (
    <main className="relative z-10 flex min-h-dvh flex-col items-center gap-6 px-4 py-10">
      <div className="rounded-full bg-white/90 py-2 pl-2 pr-5 shadow-lg shadow-slate-950/20">
        <Brand />
      </div>
      <GlassCard className="w-full max-w-3xl">
        <h1 className="mb-4 font-display text-2xl font-extrabold tracking-tight text-ink">Termos e Condições</h1>
        <TermsText />
      </GlassCard>
      <SiteAnalytics />
    </main>
  );
}
