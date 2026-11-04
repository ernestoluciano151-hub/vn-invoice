"use client";

import { addCompanyNoteAction, reactivateCompanyAction, revokeCompanySessionsAction, suspendCompanyAction } from "@/app/backoffice/(staff)/empresas/actions";
import { NoteForm, ReasonAction } from "./reason-action";

/** Acções da ficha da empresa, só as que o papel pode fazer (o servidor volta a verificar). */
export function CompanyActions({ tenantId, suspended, can }: { tenantId: string; suspended: boolean; can: { suspend: boolean; revoke: boolean } }) {
  if (!can.suspend && !can.revoke) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {can.suspend &&
        (suspended ? (
          <ReasonAction
            label="Reactivar"
            title="Reactivar a empresa"
            confirmLabel="Reactivar"
            text="A empresa volta ao estado de antes da suspensão. Se pagou entretanto, fica activa. O trial não se prolonga."
            run={(reason) => reactivateCompanyAction(tenantId, reason)}
          />
        ) : (
          <ReasonAction
            label="Suspender"
            title="Suspender a empresa"
            confirmLabel="Suspender"
            danger
            text="Tudo pára na empresa, menos a página da subscrição. As pessoas vêem só «A conta está suspensa. Fale connosco para saber mais.» O motivo fica interno. Um pagamento que entre durante a suspensão fica registado, mas a conta continua suspensa até alguém a reactivar."
            run={(reason) => suspendCompanyAction(tenantId, reason)}
          />
        ))}
      {can.revoke && (
        <ReasonAction
          label="Terminar sessões"
          title="Terminar as sessões"
          confirmLabel="Terminar"
          text="Todas as pessoas da empresa saem de todos os dispositivos, também de outras empresas de que façam parte. Voltam a entrar com a senha."
          run={(reason) => revokeCompanySessionsAction(tenantId, reason)}
        />
      )}
    </div>
  );
}

export function CompanyNoteForm({ tenantId }: { tenantId: string }) {
  return <NoteForm add={(body) => addCompanyNoteAction(tenantId, body)} />;
}
