import { SiteAnalytics } from "@/components/analytics/site-analytics";
import { Brand } from "@/components/layout/brand";

/** Páginas de entrada, registo e recuperação: um cartão central, sem a navegação da app. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative z-10 flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      {/* A marca usa texto escuro: vai numa pílula clara para se ler sobre o fundo. */}
      <div className="rounded-full bg-white/90 py-2 pl-2 pr-5 shadow-lg shadow-slate-950/20">
        <Brand />
      </div>
      <div className="w-full max-w-sm">{children}</div>
      <SiteAnalytics />
    </main>
  );
}
