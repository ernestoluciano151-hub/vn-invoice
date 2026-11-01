import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { ToastProvider } from "@/components/ui/toast";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <a
        href="#main"
        className="sr-only z-[70] rounded-lg bg-white px-3 py-2 text-sm font-bold focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Saltar para o conteúdo
      </a>
      <Sidebar />
      <div className="relative z-10 px-3 py-3 sm:px-4 lg:pl-[20rem] lg:pr-6 lg:pt-4">
        <Topbar />
        <main id="main" tabIndex={-1} className="outline-none">
          {children}
        </main>
      </div>
    </ToastProvider>
  );
}
