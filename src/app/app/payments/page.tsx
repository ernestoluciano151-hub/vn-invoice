import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Pagamentos" };

export default function Page() {
  return (
    <ModulePlaceholder
      title="Pagamentos"
      description="Recebimentos e referências Multicaixa"
      phase="Fase 7"
      details="Registo de recebimentos e pagamentos por referência Multicaixa. A integração com a EMIS só será activada com documentação e credenciais oficiais."
    />
  );
}
