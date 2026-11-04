import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { navFor } from "@/modules/platform-admin/domain/nav";
import { PLATFORM_ROLE_LABELS } from "@/modules/platform-admin/domain/permissions";
import { requirePlatformSession } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Painel" };

export default async function Page() {
  const context = await requirePlatformSession();
  const areas = navFor(context.role).filter((item) => item.href !== "/backoffice");
  return (
    <>
      <PageHeader title={`Olá, ${context.name}`} description={`Está a usar o backoffice com o papel ${PLATFORM_ROLE_LABELS[context.role]}.`} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {areas.map((area) => (
          <Link key={area.href} href={area.href} className="focus-ring rounded-glass">
            <GlassCard className="h-full transition hover:-translate-y-0.5">
              <p className="font-display text-base font-bold text-ink">{area.label}</p>
            </GlassCard>
          </Link>
        ))}
      </div>
      <p className="mt-6 text-xs text-slate-400">
        A sessão termina depois de 30 minutos sem actividade e, de qualquer forma, ao fim de 8 horas. Nenhuma página do backoffice confirma
        pagamentos: a confirmação é só automática, pela EasyPay.
      </p>
    </>
  );
}
