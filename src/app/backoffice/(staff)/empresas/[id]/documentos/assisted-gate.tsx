import Link from "next/link";
import { GlassCard } from "@/components/ui/glass-card";

/** Mostrado quando a empresa não tem o acesso do suporte autorizado (ou a autorização terminou). */
export function AssistedClosed({ tenantId }: { tenantId: string }) {
  return (
    <GlassCard>
      <p className="text-sm font-semibold text-ink">A empresa não tem o acesso do suporte autorizado neste momento.</p>
      <p className="mt-1 text-xs text-ink-muted">
        Peça ao cliente que abra Configurações, Utilizadores, e escolha «Autorizar durante 1 hora». O acesso termina sozinho ao fim da hora.
      </p>
      <Link href={`/backoffice/empresas/${tenantId}`} className="mt-3 inline-block text-xs font-semibold text-primary hover:underline">
        Voltar à ficha da empresa
      </Link>
    </GlassCard>
  );
}
