import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Ajuda e suporte" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Ajuda e suporte"
      description="Guias e contacto"
      phase="Fase 8"
      details="Guias de utilização e canal de suporte."
    />
  );
}
