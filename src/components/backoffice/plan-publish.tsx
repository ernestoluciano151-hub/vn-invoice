"use client";

import { publishPlanVersionAction } from "@/app/backoffice/(staff)/comercial/actions";
import { ReasonAction } from "./reason-action";

/** Publicar um rascunho do catálogo (só PLATFORM_ADMIN). Não se desfaz: a versão publicada fica congelada. */
export function PlanPublish({ id, planName, version }: { id: string; planName: string; version: number }) {
  return (
    <ReasonAction
      label="Publicar"
      title={`Publicar ${planName} v${version}`}
      confirmLabel="Publicar"
      text="Os clientes passam a poder comprar esta versão com estes preços e limites. Depois de publicada não muda: um preço novo pede uma versão nova. Os preços são sem IVA e já incluem o Imposto do Selo."
      run={(reason) => publishPlanVersionAction(id, reason)}
    />
  );
}
