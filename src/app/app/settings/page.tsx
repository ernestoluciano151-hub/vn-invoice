import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Configurações" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Configurações"
      description="Empresa, séries, impostos e integração AGT"
      phase="Fases 4–5"
      details="Dados da empresa, utilizadores e permissões, séries, taxas fiscais confirmadas e credenciais AGT (guardadas no servidor)."
    />
  );
}
