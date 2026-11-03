import { AccountProvider } from "@/components/layout/account-context";
import { DataScope } from "@/components/layout/data-scope";
import { LocalDataImport } from "@/components/layout/local-data-import";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { ToastProvider } from "@/components/ui/toast";
import { TENANT_ROLE_LABELS, can } from "@/modules/authorization/domain/permissions";
import { requireTenantContext } from "@/modules/identity/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Sessão e empresa activa validadas no servidor em cada pedido (o proxy só redirecciona).
  const context = await requireTenantContext();
  const account = {
    userName: context.userName,
    userEmail: context.userEmail,
    tenantName: context.tenantName,
    roleLabel: TENANT_ROLE_LABELS[context.role],
  };
  return (
    <AccountProvider account={account}>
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
            {/* Dados de outra sessão ou empresa nunca ficam no ecrã depois de mudar. */}
            <DataScope scopeKey={`${context.userId}:${context.tenantId}`}>
              <LocalDataImport tenantName={context.tenantName} canImport={can(context.role, "settings", "update")} />
              {children}
            </DataScope>
          </main>
        </div>
      </ToastProvider>
    </AccountProvider>
  );
}
