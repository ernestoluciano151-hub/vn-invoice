import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Facturas e recibos" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Facturas e recibos"
      description="Documentos emitidos e respectivo estado"
      phase="Fase 5"
      details="Listagem com estado interno e estado de validação AGT, filtros, pesquisa e detalhe fiscal de cada documento."
    />
  );
}
