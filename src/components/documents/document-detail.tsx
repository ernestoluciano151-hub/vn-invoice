"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Ban, Check, Copy, FileOutput, History, Link2, Pencil, Printer, Trash2, X } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton, GlassLinkButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/layout/page-header";
import { useHydrated } from "@/lib/use-hydrated";
import { localId } from "@/lib/id";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { formatMoney } from "@/modules/invoicing/domain/money";
import {
  cancelDocument,
  cloneDocument,
  convertProformaToInvoice,
  deleteDraft,
  detachLink,
  displayStatus,
  respondToProforma,
  validityDaysLeft,
} from "@/modules/documents/domain/lifecycle";
import type { DocumentEvent } from "@/modules/documents/types";
import type { DocumentLink, StoredDocument } from "@/modules/documents/stored";
import { useCompanySettings } from "@/components/settings/use-company-settings";
import { useDocuments } from "./use-documents";
import { DocumentPaper } from "./document-paper";
import { ReasonDialog } from "./reason-dialog";
import { documentTotals, formatDateTime, paperData } from "./document-view";

const EVENT_LABEL: Record<DocumentEvent["action"], string> = {
  created: "Criado",
  updated: "Alterado",
  issued: "Emitido",
  sent: "Enviado",
  payment_registered: "Pagamento registado",
  cancelled: "Anulado",
  archived: "Arquivado",
  comment: "Comentário",
  converted: "Convertido em factura",
  accepted: "Aceite pelo cliente",
  refused: "Recusado pelo cliente",
  cloned: "Duplicado",
};

const LINK_LABEL: Record<DocumentLink["relation"], string> = {
  converted_from: "Criada a partir da pró-forma",
  converted_to: "Convertida na factura",
  cloned_from: "Cópia de",
};

type Dialog = "delete" | "cancel" | "accept" | "refuse" | "convert" | null;

export function DocumentDetail({ id, today }: { id: string; today: string }) {
  const hydrated = useHydrated();
  const { documents, upsert, saveAll, removeDraft } = useDocuments();
  const { company } = useCompanySettings();
  const [dialog, setDialog] = useState<Dialog>(null);
  const toast = useToast();
  const router = useRouter();

  if (!hydrated) return <LoadingState label="A abrir o documento…" />;

  const doc = documents.find((d) => d.id === id);
  if (!doc) {
    return (
      <ErrorState
        title="Documento não encontrado"
        description="Pode ter sido apagado, ou foi criado noutro navegador."
        action={<GlassLinkButton href="/app/invoices">Ver documentos</GlassLinkButton>}
      />
    );
  }

  const type = getDocumentType(doc.type);
  const status = displayStatus(doc, today);
  const isDraft = doc.status === "draft";
  const isProforma = doc.type === "proforma";
  const convertedTo = doc.links.find((l) => l.relation === "converted_to");
  const canRespond = isProforma && doc.status === "issued" && !convertedTo;
  const canConvert = canRespond && doc.response !== "refused";
  const canCancel = doc.status === "issued" && type.nonFiscal;
  const daysLeft = validityDaysLeft(doc, today);
  const totals = documentTotals(doc, today);
  const now = () => new Date().toISOString();

  function storageFailed() {
    toast({ tone: "error", title: "Não foi possível guardar", description: "O armazenamento do navegador não está disponível." });
  }

  function save(next: StoredDocument, title: string): boolean {
    if (!upsert(next)) {
      storageFailed();
      return false;
    }
    toast({ tone: "success", title });
    return true;
  }

  function respond(response: "accepted" | "refused") {
    const r = respondToProforma(doc!, response, now());
    setDialog(null);
    if (!r.ok) return toast({ tone: "error", title: "Não foi possível actualizar", description: r.reasons[0] });
    save(r.value, response === "accepted" ? "Pró-forma marcada como aceite" : "Pró-forma marcada como recusada");
  }

  function convert() {
    const r = convertProformaToInvoice(doc!, localId("doc"), now(), today);
    setDialog(null);
    if (!r.ok) return toast({ tone: "error", title: "Não foi possível converter", description: r.reasons[0] });
    if (!saveAll([r.value.proforma, r.value.invoice])) return storageFailed();
    toast({ tone: "success", title: "Rascunho de factura criado", description: "Reveja os dados antes de emitir." });
    router.push(`/app/invoices/${r.value.invoice.id}/edit`);
  }

  function duplicate() {
    const copy = cloneDocument(doc!, localId("doc"), now(), today);
    if (!upsert(copy)) return storageFailed();
    toast({ tone: "success", title: "Cópia criada", description: "Abrimos o novo rascunho, com a data de hoje." });
    router.push(`/app/invoices/${copy.id}/edit`);
  }

  function cancel(reason: string): boolean {
    const r = cancelDocument(doc!, reason, now());
    if (!r.ok) {
      toast({ tone: "error", title: "Não foi possível anular", description: r.reasons[0] });
      return false;
    }
    if (!save(r.value, `${type.shortLabel} ${doc!.number} anulada`)) return false;
    setDialog(null);
    return true;
  }

  function remove(reason: string): boolean {
    const at = now();
    const r = deleteDraft(doc!, reason, at, localId("deleted"));
    if (!r.ok) {
      toast({ tone: "error", title: "Não foi possível apagar", description: r.reasons[0] });
      return false;
    }
    // Se este rascunho veio de uma pró-forma, ela deixa de apontar para ele.
    const parents = doc!.links
      .filter((l) => l.relation === "converted_from")
      .map((l) => documents.find((d) => d.id === l.id))
      .filter((d) => d !== undefined)
      .map((p) => detachLink(p, doc!.id, at, `Rascunho de factura apagado: ${r.value.reason}`));
    if (!removeDraft(r.value) || !saveAll(parents)) {
      storageFailed();
      return false;
    }
    setDialog(null);
    toast({ tone: "success", title: "Rascunho apagado", description: "O motivo ficou registado." });
    router.push("/app/invoices");
    return true;
  }

  const title = doc.number ? `${type.label} ${doc.number}` : `${type.label} (rascunho)`;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/app/invoices" className="focus-ring inline-flex w-fit items-center gap-1.5 rounded-lg text-xs font-semibold text-ink-muted hover:text-ink">
        <ArrowLeft aria-hidden className="size-3.5" />
        Documentos
      </Link>

      <PageHeader
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            <span>
              {doc.draft.customer?.name ?? "Sem cliente"} · {formatMoney(totals.total)}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {isDraft && (
              <GlassLinkButton href={`/app/invoices/${doc.id}/edit`} variant="accent">
                <Pencil aria-hidden className="size-4" />
                Editar e emitir
              </GlassLinkButton>
            )}
            {!isDraft && (
              <GlassButton onClick={() => window.print()}>
                <Printer aria-hidden className="size-4" />
                Imprimir
              </GlassButton>
            )}
            <GlassButton onClick={duplicate}>
              <Copy aria-hidden className="size-4" />
              Duplicar
            </GlassButton>
          </div>
        }
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-4">
          {doc.status === "cancelled" && doc.cancellation && (
            <div role="status" className="glass flex items-start gap-3 rounded-glass border-red-200 p-4 text-xs">
              <Ban aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
              <div>
                <p className="font-bold text-danger-ink">Anulada em {formatDateTime(doc.cancellation.at)}</p>
                <p className="mt-1 leading-relaxed text-ink-muted">{doc.cancellation.reason}</p>
              </div>
            </div>
          )}

          {daysLeft !== null && daysLeft <= 3 && (
            <div role="status" className="glass flex items-start gap-3 rounded-glass p-4 text-xs">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              <p className="leading-relaxed text-ink-muted">
                {daysLeft < 0
                  ? `A validade terminou a ${formatDateIso(doc.draft.dueDate)}. Se o cliente ainda quiser avançar, duplique-a com a data de hoje.`
                  : daysLeft === 0
                    ? "A validade termina hoje."
                    : `A validade termina dentro de ${daysLeft} ${daysLeft === 1 ? "dia" : "dias"}.`}
              </p>
            </div>
          )}

          {(canRespond || canConvert || canCancel || isDraft || convertedTo) && (
            <GlassCard aria-labelledby="actions-title" className="flex flex-col gap-3">
              <SectionHeader titleId="actions-title" icon={<FileOutput className="size-5" />} title="O que fazer a seguir" />
              {canRespond && doc.response === "pending" && (
                <div className="grid grid-cols-2 gap-2">
                  <GlassButton onClick={() => setDialog("accept")}>
                    <Check aria-hidden className="size-4 text-success" />
                    Aceite
                  </GlassButton>
                  <GlassButton onClick={() => setDialog("refuse")}>
                    <X aria-hidden className="size-4 text-danger" />
                    Recusada
                  </GlassButton>
                </div>
              )}
              {canConvert && (
                <GlassButton variant="accent" onClick={() => setDialog("convert")}>
                  <FileOutput aria-hidden className="size-4" />
                  Converter em factura
                </GlassButton>
              )}
              {convertedTo && (
                <GlassLinkButton href={`/app/invoices/${convertedTo.id}`}>
                  <Link2 aria-hidden className="size-4" />
                  Abrir a factura
                </GlassLinkButton>
              )}
              {canCancel && (
                <GlassButton variant="danger" onClick={() => setDialog("cancel")}>
                  <Ban aria-hidden className="size-4" />
                  Anular pró-forma
                </GlassButton>
              )}
              {isDraft && (
                <GlassButton variant="danger" onClick={() => setDialog("delete")}>
                  <Trash2 aria-hidden className="size-4" />
                  Apagar rascunho
                </GlassButton>
              )}
            </GlassCard>
          )}

          {doc.links.length > 0 && (
            <GlassCard aria-labelledby="links-title" className="flex flex-col gap-3">
              <SectionHeader titleId="links-title" icon={<Link2 className="size-5" />} title="Documentos relacionados" />
              <ul className="flex flex-col gap-1.5 text-xs">
                {doc.links.map((l) => {
                  const exists = documents.some((d) => d.id === l.id);
                  const label = l.number ?? `${getDocumentType(l.type).shortLabel} (rascunho)`;
                  return (
                    <li key={`${l.relation}-${l.id}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ink-subtle">{LINK_LABEL[l.relation]}</span>
                      {exists ? (
                        <Link href={`/app/invoices/${l.id}`} className="focus-ring rounded font-bold text-primary hover:underline">
                          {label}
                        </Link>
                      ) : (
                        <span className="font-bold text-ink-muted">{label}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </GlassCard>
          )}

          <GlassCard aria-labelledby="history-title" className="flex flex-col gap-3">
            <SectionHeader titleId="history-title" icon={<History className="size-5" />} title="Histórico" />
            <ol className="flex flex-col gap-3 border-l border-white/70 pl-4">
              {[...doc.history].reverse().map((e, i) => (
                <li key={`${e.at}-${i}`} className="relative text-xs">
                  <span aria-hidden className="absolute -left-[1.3rem] top-1 size-2 rounded-full bg-primary" />
                  <p className="font-bold text-ink">{EVENT_LABEL[e.action]}</p>
                  {e.detail && <p className="leading-relaxed text-ink-muted">{e.detail}</p>}
                  <p className="text-[11px] text-ink-subtle">
                    {formatDateTime(e.at)} · {e.actor}
                  </p>
                </li>
              ))}
            </ol>
          </GlassCard>
        </div>

        <div className="min-w-0 xl:col-span-8">
          <div className="mx-auto max-w-[760px]">
            <DocumentPaper data={paperData(doc, company, today)} />
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === "accept"}
        onClose={() => setDialog(null)}
        onConfirm={() => respond("accepted")}
        title="O cliente aceitou a pró-forma?"
        description="Fica marcada como aceite. Depois pode convertê-la em factura."
        confirmLabel="Sim, aceitou"
      />
      <ConfirmDialog
        open={dialog === "refuse"}
        onClose={() => setDialog(null)}
        onConfirm={() => respond("refused")}
        title="O cliente recusou a pró-forma?"
        description="Fica marcada como recusada e já não pode ser convertida em factura. Pode sempre duplicá-la para fazer uma proposta nova."
        confirmLabel="Sim, recusou"
        tone="dark"
      />
      <ConfirmDialog
        open={dialog === "convert"}
        onClose={() => setDialog(null)}
        onConfirm={convert}
        title="Converter em factura?"
        description="Criamos um rascunho de factura com o mesmo cliente e os mesmos itens, com a data de hoje. A pró-forma fica marcada como aceite e ligada a essa factura."
        confirmLabel="Criar rascunho de factura"
      />
      <ReasonDialog
        open={dialog === "cancel"}
        onClose={() => setDialog(null)}
        onConfirm={cancel}
        title={`Anular a ${doc.number}?`}
        description="A pró-forma continua guardada, marcada como anulada e com o motivo. O número não volta a ser usado. Esta acção não se desfaz."
        confirmLabel="Anular"
        placeholder="Ex.: o cliente desistiu da compra"
      />
      <ReasonDialog
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        onConfirm={remove}
        title="Apagar este rascunho?"
        description="O rascunho ainda não tem número, por isso pode ser apagado. Guardamos a data e o motivo no registo de rascunhos apagados."
        confirmLabel="Apagar"
        placeholder="Ex.: criado por engano"
      />
    </div>
  );
}
