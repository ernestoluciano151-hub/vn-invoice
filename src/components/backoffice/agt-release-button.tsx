"use client";

import { releaseAbandonedSubmissionAction } from "@/app/backoffice/(staff)/agt/actions";
import { ReasonAction } from "@/components/backoffice/reason-action";

/** Botão «Voltar a enviar» de um pedido abandonado antes de chegar à AGT (Revisão AGT). */
export function AgtReleaseButton({ tenantId, submissionUuid, documents }: { tenantId: string; submissionUuid: string; documents: number }) {
  return (
    <ReasonAction
      label="Voltar a enviar"
      title="Voltar a enviar à AGT"
      confirmLabel="Voltar a enviar"
      text={
        <>
          {documents === 1 ? "O documento sai" : `Os ${documents} documentos saem`} num pedido novo à AGT. A AGT disse não os conhecer numa consulta
          recente. Se afinal já tiver algum, responde que já consta e a consulta diária confirma-o. O pedido antigo fica guardado como estava.
        </>
      }
      run={(reason) => releaseAbandonedSubmissionAction(tenantId, submissionUuid, reason)}
    />
  );
}
