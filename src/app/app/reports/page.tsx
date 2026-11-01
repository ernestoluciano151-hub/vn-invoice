import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Relatórios" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Relatórios"
      description="Relatórios de facturação"
      phase="Fase 5"
      details="Relatórios por período, cliente e estado. A exportação SAF-T (AO) aguarda confirmação dos requisitos oficiais."
    />
  );
}
