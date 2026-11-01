import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Produtos e serviços" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Produtos e serviços"
      description="Catálogo de artigos"
      phase="Fase 5"
      details="Catálogo com preços, unidades e taxas configuradas. Hoje o editor usa um catálogo de demonstração."
    />
  );
}
