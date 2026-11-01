import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Clientes" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Clientes"
      description="Gestão de clientes da empresa"
      phase="Fase 5"
      details="Criação, edição e histórico de documentos por cliente, com isolamento por empresa."
    />
  );
}
