import { Brand } from "@/components/layout/brand";

/** Entrada, segundo passo, senha e activação do 2FA da equipa: um cartão central, sem navegação. */
export default function BackofficeGuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative z-10 flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-3 rounded-full bg-white/90 py-2 pl-2 pr-5 shadow-lg shadow-slate-950/20">
        <Brand />
        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">Backoffice</span>
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
