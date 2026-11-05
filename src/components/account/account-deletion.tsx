"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Trash2 } from "lucide-react";
import { cancelAccountDeletion, requestAccountDeletion } from "@/app/app/conta/actions";
import { GlassButton } from "@/components/ui/button";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { Field, GlassTextarea } from "@/components/ui/field";
import { ConfirmDialog, GlassModal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { DELETION_COMMENT_MAX, DELETION_REASONS, type DeletionReasonCode } from "@/modules/tenancy/domain/deletion-request";
import type { OpenDeletionRequest } from "@/modules/tenancy/deletion-requests-store";

const DATE = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Luanda" });

const KEPT =
  "Os documentos fiscais emitidos e os registos que a lei obriga a guardar não são apagados: ficam conservados durante o prazo legal, mesmo depois de a conta ser eliminada.";

export type AccountDeletionView = {
  companyName: string;
  /** Só o proprietário pede a eliminação. */
  isOwner: boolean;
  /** Conta pausada: a exportação só volta depois de regularizar (D-20). */
  paused: boolean;
  open: OpenDeletionRequest | null;
};

type Step = "export" | "reason" | "confirm";

/** Uma só janela, cujo conteúdo muda a cada passo (fechar uma janela e abrir outra perdia o passo). */
const STEP_TITLE: Record<Step, string> = {
  export: "Já exportou as suas informações?",
  reason: "Porque quer eliminar a conta?",
  confirm: "Confirmar a eliminação da conta",
};
const REASON_HINT = "A sua resposta ajuda-nos a melhorar. É opcional: pode continuar sem responder.";

/**
 * Eliminar a conta da empresa em «A minha conta» (decisões de 04/11/2026, §3, e pedido do responsável no
 * mesmo dia): primeiro o aviso para exportar as informações, depois o motivo (opcional, para melhorarmos) e,
 * por fim, a confirmação. O pedido fica registado e a nossa equipa trata dele; nada é apagado neste momento.
 */
export function AccountDeletion({ view }: { view: AccountDeletionView }) {
  const toast = useToast();
  const [step, setStep] = useState<Step | null>(null);
  const [choice, setChoice] = useState<DeletionReasonCode | "">("");
  const [comment, setComment] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const { open } = view;

  function close() {
    setStep(null);
    setUnderstood(false);
  }

  async function confirm() {
    setBusy(true);
    const result = await requestAccountDeletion({ choice, comment });
    setBusy(false);
    if (!result.ok) {
      toast({ tone: "error", title: "Não foi possível enviar o pedido", description: result.error });
      return;
    }
    close();
    setChoice("");
    setComment("");
    toast({ tone: "success", title: "Pedido de eliminação registado", description: "A nossa equipa vai tratar dele." });
  }

  async function cancel() {
    setBusy(true);
    const result = await cancelAccountDeletion();
    setBusy(false);
    setCancelling(false);
    if (!result.ok) {
      toast({ tone: "error", title: "Não foi possível cancelar", description: result.error });
      return;
    }
    toast({ tone: "success", title: "Pedido de eliminação cancelado" });
  }

  function footer(current: Step) {
    if (current === "export") {
      return (
        <>
          <GlassButton onClick={close}>Voltar</GlassButton>
          <GlassButton variant="danger" onClick={() => setStep("reason")}>
            Já exportei, continuar
          </GlassButton>
        </>
      );
    }
    if (current === "reason") {
      return (
        <>
          <GlassButton onClick={() => setStep("export")}>Voltar</GlassButton>
          <GlassButton variant="danger" onClick={() => setStep("confirm")}>
            Continuar
          </GlassButton>
        </>
      );
    }
    return (
      <>
        <GlassButton onClick={() => setStep("reason")}>Voltar</GlassButton>
        <GlassButton variant="danger" onClick={confirm} loading={busy} disabled={!understood}>
          Confirmar a eliminação
        </GlassButton>
      </>
    );
  }

  const requestedBy = open?.requestedByName ? ` por ${open.requestedByName}` : "";
  const description = open
    ? `Pedido feito a ${DATE.format(new Date(open.createdAt))}${requestedBy}. A nossa equipa vai tratar dele e, até lá, pode cancelá-lo.`
    : view.isOwner
      ? `Se deixar de usar o VN INVOICE, pode pedir que a conta da empresa ${view.companyName} seja eliminada.`
      : `Só o proprietário da empresa ${view.companyName} pode pedir a eliminação da conta.`;

  return (
    <GlassCard className="flex flex-col gap-4" aria-label="Eliminar conta">
      <SectionHeader
        icon={<Trash2 className="size-4" />}
        title="Eliminar conta"
        description={description}
        action={open ? <StatusBadge tone="warning">Pedido em aberto</StatusBadge> : undefined}
      />
      {view.isOwner && (
        <div className="flex justify-end">
          {open ? (
            <GlassButton variant="ghost" size="sm" onClick={() => setCancelling(true)}>
              Cancelar o pedido
            </GlassButton>
          ) : (
            <GlassButton variant="danger" size="sm" onClick={() => setStep("export")}>
              Eliminar conta
            </GlassButton>
          )}
        </div>
      )}

      <GlassModal open={step !== null} onClose={close} title={step ? STEP_TITLE[step] : ""} description={step === "reason" ? REASON_HINT : undefined} footer={step && footer(step)}>
        {step === "export" && (
          <div className="flex flex-col gap-3 text-sm leading-relaxed text-ink-muted">
            <p>
              Quando a conta for eliminada, deixa de conseguir entrar e consultar os documentos, os clientes, os artigos e os relatórios da empresa.
              Antes de continuar, guarde o que precisar: descarregue os PDF dos documentos e exporte os relatórios.
            </p>
            {view.paused ? (
              <p className="rounded-control border border-warning/40 bg-warning/15 p-3 text-xs font-semibold text-warning-ink">
                A conta está pausada e, por isso, a exportação só volta a funcionar depois de regularizar a subscrição.
              </p>
            ) : (
              <Link href="/app/reports" className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline">
                <Download aria-hidden className="size-3.5" />
                Ir para os Relatórios e exportar
              </Link>
            )}
            <p className="text-xs">{KEPT}</p>
          </div>
        )}
        {step === "reason" && (
          <div className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Motivo</legend>
              {(Object.keys(DELETION_REASONS) as DeletionReasonCode[]).map((code) => (
                <label key={code} className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="radio"
                    name="deletion-reason"
                    value={code}
                    checked={choice === code}
                    onChange={() => setChoice(code)}
                    className="size-4 accent-blue-600"
                  />
                  <span>{DELETION_REASONS[code]}</span>
                </label>
              ))}
            </fieldset>
            <Field label="Quer contar-nos mais? (opcional)">
              {({ id, describedBy }) => (
                <GlassTextarea id={id} aria-describedby={describedBy} value={comment} maxLength={DELETION_COMMENT_MAX} onChange={(e) => setComment(e.target.value)} />
              )}
            </Field>
          </div>
        )}
        {step === "confirm" && (
          <div className="flex flex-col gap-3 text-sm leading-relaxed text-ink-muted">
            <p>
              Vai pedir a eliminação da conta da empresa <strong className="text-ink">{view.companyName}</strong>. A nossa equipa trata do pedido e, até
              lá, pode cancelá-lo aqui.
            </p>
            <p className="text-xs">{KEPT}</p>
            <label className="flex items-start gap-2 text-xs text-ink">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-0.5 size-4 accent-blue-600" />
              <span>Compreendo que, quando o pedido for tratado, eu e a minha equipa deixamos de ter acesso à conta e aos seus dados.</span>
            </label>
          </div>
        )}
      </GlassModal>

      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={cancel}
        loading={busy}
        title="Cancelar o pedido de eliminação?"
        description="A conta continua como está e o pedido deixa de ser tratado."
        confirmLabel="Cancelar o pedido"
        cancelLabel="Manter o pedido"
      />
    </GlassCard>
  );
}
