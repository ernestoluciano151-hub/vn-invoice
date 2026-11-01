import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Dashboard"
      description="Visão geral da actividade da empresa"
      phase="Fase 5"
      details="Indicadores de facturação, vencimentos e recebimentos, calculados a partir de documentos reais."
    />
  );
}
