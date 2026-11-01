import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Subscrição" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Subscrição"
      description="Plano, período experimental e pagamentos da subscrição"
      phase="Fase 6"
      details="Período experimental de 30 dias calculado no servidor, planos definidos pelo administrador e renovação."
    />
  );
}
