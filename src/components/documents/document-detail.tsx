"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  Copy,
  Download,
  FileJson,
  FileMinus2,
  FileOutput,
  FilePlus2,
  History,
  Link2,
  Mail,
  Pencil,
  Printer,
  Scale,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton, GlassLinkButton, buttonClasses } from "@/components/ui/button";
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
import { adjustmentBlockers, createAdjustment, type AdjustmentKind } from "@/modules/documents/domain/adjustments";
import { AGT_ORIGIN_REJECTED, createCorrection } from "@/modules/documents/domain/lifecycle";
import { cancelReceipt } from "@/modules/documents/domain/receipts";
import { ADJUSTABLE_TYPES, SETTLEABLE_TYPES, settlement, settlementView } from "@/modules/documents/domain/settlement";
import { Money } from "@/modules/invoicing/domain/money";
import type { DocumentEvent } from "@/modules/documents/types";
import type { DocumentLink, StoredDocument } from "@/modules/documents/stored";
import { useCompanySettings } from "@/components/settings/use-company-settings";
import { defaultEmailMessage } from "@/modules/company/domain/company-form";
import { useDocuments } from "./use-documents";
import { DocumentPaper } from "./document-paper";
import { printCopyLabels } from "@/modules/documents/domain/print-copies";
import { PrintablePaper } from "./printable-paper";
import { ReceiptPaper } from "./receipt-paper";
import { ReasonDialog } from "./reason-dialog";
import { SendDocumentDialog } from "./send-document-dialog";
import { FiscalInfoCard, useFiscalInfo } from "./fiscal-info-card";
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
  credited: "Nota de crédito emitida",
  debited: "Nota de débito emitida",
  payment_cancelled: "Recibo anulado",
  advance_linked: "Ligado à factura final",
  corrected: "Correcção",
};

const LINK_LABEL: Record<DocumentLink["relation"], string> = {
  converted_from: "Criada a partir da pró-forma",
  converted_to: "Convertida na factura",
  cloned_from: "Cópia de",
  adjusts: "Referente a",
  adjusted_by: "Corrigida por",
  settles: "Pagou",
  settled_by: "Recibo",
  uses_advance: "Adiantamento",
  advance_used_by: "Usado na factura",
  corrects: "Corrige o documento rejeitado",
  corrected_by: "Corrigido por",
};

/** Ligações que apontam para o documento «pai»: se este rascunho for apagado, o pai deixa de apontar para ele. */
const PARENT_RELATIONS: DocumentLink["relation"][] = ["converted_from", "adjusts", "corrects"];

type Dialog = "delete" | "cancel" | "cancelReceipt" | "accept" | "refuse" | "convert" | "send" | null;

export function DocumentDetail({ id, today }: { id: string; today: string }) {
  const hydrated = useHydrated();
  const { documents, upsert, saveAll, removeDraft, reload } = useDocuments();
  const { company } = useCompanySettings();
  const [dialog, setDialog] = useState<Dialog>(null);
  const toast = useToast();
  const router = useRouter();
  const [correcting, setCorrecting] = useState(false);
  const current = documents.find((d) => d.id === id);
  // Estado na AGT: só documentos fiscais numerados (a pró-forma e o rascunho não vão para a AGT).
  const fiscal = useFiscalInfo(id, Boolean(current && current.status !== "draft" && !getDocumentType(current.type).nonFiscal));

  if (!hydrated) return <LoadingState label="A abrir o documento…" />;

  const doc = current;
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
  const isReceipt = doc.type === "receipt";
  const canCancelReceipt = isReceipt && doc.status === "issued";
  // Notas e recibos ficam presos à origem: duplicar não faz sentido.
  const canDuplicate = !isReceipt && !doc.draft.origin;
  const daysLeft = validityDaysLeft(doc, today);
  const totals = documentTotals(doc, today);
  const balance = doc.status === "issued" && (SETTLEABLE_TYPES.includes(doc.type) || ADJUSTABLE_TYPES.includes(doc.type)) ? settlement(doc, documents) : null;
  const balanceView = settlementView(doc, documents, today);
  const canPay = balance !== null && SETTLEABLE_TYPES.includes(doc.type) && new Money(balance.open).gt(0);
  const adjustable = doc.status === "issued" && ADJUSTABLE_TYPES.includes(doc.type);
  // D3 (F7): nota de crédito ou de débito sobre um documento rejeitado pela AGT fica recusada até à resposta da AGT.
  const rejectedByAgt = fiscal.info?.state === "rejected";
  const creditBlockers = adjustable ? (rejectedByAgt ? [AGT_ORIGIN_REJECTED] : adjustmentBlockers(doc, "credit_note", documents)) : [];
  const fiscalActions = adjustable || canPay;
  const now = () => new Date().toISOString();

  function storageFailed(error: string) {
    toast({ tone: "error", title: "Não foi possível guardar", description: error });
  }

  async function save(next: StoredDocument, title: string): Promise<boolean> {
    const saved = await upsert(next);
    if (!saved.ok) {
      storageFailed(saved.error);
      return false;
    }
    toast({ tone: "success", title });
    return true;
  }

  async function respond(response: "accepted" | "refused") {
    const r = respondToProforma(doc!, response, now());
    setDialog(null);
    if (!r.ok) return toast({ tone: "error", title: "Não foi possível actualizar", description: r.reasons[0] });
    await save(r.value, response === "accepted" ? "Pró-forma marcada como aceite" : "Pró-forma marcada como recusada");
  }

  async function convert() {
    const r = convertProformaToInvoice(doc!, localId("doc"), now(), today);
    setDialog(null);
    if (!r.ok) return toast({ tone: "error", title: "Não foi possível converter", description: r.reasons[0] });
    const saved = await saveAll([r.value.proforma, r.value.invoice]);
    if (!saved.ok) return storageFailed(saved.error);
    toast({ tone: "success", title: "Rascunho de factura criado", description: "Reveja os dados antes de emitir." });
    router.push(`/app/invoices/${r.value.invoice.id}/edit`);
  }

  async function adjust(kind: AdjustmentKind) {
    const r = createAdjustment(doc!, kind, localId("doc"), now(), today, documents, () => localId("line"));
    if (!r.ok) return toast({ tone: "error", title: "Não foi possível criar", description: r.reasons[0] });
    const saved = await saveAll([r.value.origin, r.value.adjustment]);
    if (!saved.ok) return storageFailed(saved.error);
    router.push(`/app/invoices/${r.value.adjustment.id}/edit`);
  }

  async function correct() {
    if (!fiscal.info) return;
    setCorrecting(true);
    const r = createCorrection(doc!, fiscal.info.agtDocumentNo, localId("doc"), now(), today);
    if (!r.ok) {
      setCorrecting(false);
      return toast({ tone: "error", title: "Não foi possível corrigir", description: r.reasons[0] });
    }
    const saved = await saveAll([r.value.rejected, r.value.correction]);
    setCorrecting(false);
    if (!saved.ok) {
      fiscal.reload();
      return storageFailed(saved.error);
    }
    toast({ tone: "success", title: "Rascunho de correcção criado", description: "Emende o que a AGT indicou e emita. Sai com outro número." });
    router.push(`/app/invoices/${r.value.correction.id}/edit`);
  }

  async function voidReceipt(reason: string): Promise<boolean> {
    const r = cancelReceipt(doc!, reason, now(), documents);
    if (!r.ok) {
      toast({ tone: "error", title: "Não foi possível anular", description: r.reasons[0] });
      return false;
    }
    const saved = await saveAll([r.value.receipt, ...r.value.settled]);
    if (!saved.ok) {
      storageFailed(saved.error);
      return false;
    }
    setDialog(null);
    toast({ tone: "success", title: `Recibo ${doc!.number} anulado`, description: "Os documentos pagos voltaram a ficar em aberto." });
    return true;
  }

  async function duplicate() {
    const copy = cloneDocument(doc!, localId("doc"), now(), today);
    const saved = await upsert(copy);
    if (!saved.ok) return storageFailed(saved.error);
    toast({ tone: "success", title: "Cópia criada", description: "Abrimos o novo rascunho, com a data de hoje." });
    router.push(`/app/invoices/${copy.id}/edit`);
  }

  async function cancel(reason: string): Promise<boolean> {
    const r = cancelDocument(doc!, reason, now());
    if (!r.ok) {
      toast({ tone: "error", title: "Não foi possível anular", description: r.reasons[0] });
      return false;
    }
    if (!(await save(r.value, `${type.shortLabel} ${doc!.number} anulada`))) return false;
    setDialog(null);
    return true;
  }

  async function remove(reason: string): Promise<boolean> {
    const at = now();
    const r = deleteDraft(doc!, reason, at, localId("deleted"));
    if (!r.ok) {
      toast({ tone: "error", title: "Não foi possível apagar", description: r.reasons[0] });
      return false;
    }
    // Se este rascunho veio de uma pró-forma, ela deixa de apontar para ele.
    const parents = doc!.links
      .filter((l) => PARENT_RELATIONS.includes(l.relation))
      .map((l) => documents.find((d) => d.id === l.id))
      .filter((d) => d !== undefined)
      .map((p) => detachLink(p, doc!.id, at, `Rascunho de ${type.shortLabel.toLowerCase()} apagado: ${r.value.reason}`));
    const removed = await removeDraft(r.value, parents);
    if (!removed.ok) {
      storageFailed(removed.error);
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
            {balanceView && <StatusBadge tone={balanceView.tone}>{balanceView.label}</StatusBadge>}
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
            {/* Rota do servidor (não é uma página): ligação normal, abre o PDF noutro separador. */}
            <a href={`/api/documents/${doc.id}/pdf`} target="_blank" rel="noopener" className={buttonClasses("glass", "md")}>
              <Download aria-hidden className="size-4" />
              {isDraft ? "PDF do rascunho" : "PDF"}
            </a>
            {!isDraft && (
              <a href={`/api/documents/${doc.id}/json`} className={buttonClasses("glass", "md")} download>
                <FileJson aria-hidden className="size-4" />
                JSON
              </a>
            )}
            {doc.status === "issued" && (
              <GlassButton onClick={() => setDialog("send")}>
                <Mail aria-hidden className="size-4" />
                Enviar por email
              </GlassButton>
            )}
            {canDuplicate && (
              <GlassButton onClick={duplicate}>
                <Copy aria-hidden className="size-4" />
                Duplicar
              </GlassButton>
            )}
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

          {/* Estado na AGT: só documentos com número da AGT (a pró-forma e o rascunho não vão para a AGT). */}
          {!isDraft && !type.nonFiscal && <FiscalInfoCard documentId={id} load={fiscal.load} onCorrect={correct} correcting={correcting} onReload={fiscal.reload} />}

          {balance && (
            <GlassCard aria-labelledby="balance-title" className="flex flex-col gap-3">
              <SectionHeader titleId="balance-title" icon={<Scale className="size-5" />} title="Saldo" />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <dt className="text-ink-subtle">Total</dt>
                <dd className="tabular text-right font-semibold text-ink">{formatMoney(balance.total)}</dd>
                <dt className="text-ink-subtle">Creditado</dt>
                <dd className="tabular text-right font-semibold text-ink">{formatMoney(balance.credited)}</dd>
                <dt className="text-ink-subtle">Pago</dt>
                <dd className="tabular text-right font-semibold text-ink">{formatMoney(balance.paid)}</dd>
                <dt className="border-t border-white/70 pt-1.5 font-bold text-ink">Em aberto</dt>
                <dd className="tabular border-t border-white/70 pt-1.5 text-right font-display text-sm font-extrabold text-blue-900">{formatMoney(balance.open)}</dd>
              </dl>
            </GlassCard>
          )}

          {fiscalActions && (
            <GlassCard aria-labelledby="fiscal-actions-title" className="flex flex-col gap-3">
              <SectionHeader titleId="fiscal-actions-title" icon={<Wallet className="size-5" />} title="Pagamentos e correcções" />
              {canPay && (
                <GlassLinkButton href={`/app/invoices/new?tipo=recibo&documento=${doc.id}`} variant="accent">
                  <Wallet aria-hidden className="size-4" />
                  Registar pagamento
                </GlassLinkButton>
              )}
              {adjustable && (
                <>
                  <GlassButton onClick={() => adjust("credit_note")} disabled={creditBlockers.length > 0} aria-describedby={creditBlockers.length ? "credit-why" : undefined}>
                    <FileMinus2 aria-hidden className="size-4 text-danger" />
                    Criar nota de crédito
                  </GlassButton>
                  {creditBlockers.length > 0 && (
                    <p id="credit-why" className="-mt-1 text-[11px] leading-relaxed text-ink-subtle">
                      {creditBlockers[0]}
                    </p>
                  )}
                  <GlassButton onClick={() => adjust("debit_note")} disabled={rejectedByAgt} aria-describedby={rejectedByAgt ? "credit-why" : undefined}>
                    <FilePlus2 aria-hidden className="size-4 text-primary" />
                    Criar nota de débito
                  </GlassButton>
                </>
              )}
            </GlassCard>
          )}

          {(canRespond || canConvert || canCancel || canCancelReceipt || isDraft || convertedTo) && (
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
              {canCancelReceipt && (
                <GlassButton variant="danger" onClick={() => setDialog("cancelReceipt")}>
                  <Ban aria-hidden className="size-4" />
                  Anular recibo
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
            <PrintablePaper
              copies={printCopyLabels(company.documents.copies, doc.draft.customer?.billing)}
              render={(copy) =>
                isReceipt ? (
                  <ReceiptPaper receipt={doc} company={paperData(doc, company, today).company} documents={documents} copyLabel={copy} agtQr={fiscal.info?.qr} />
                ) : (
                  <DocumentPaper data={paperData(doc, company, today)} copyLabel={copy} agtQr={fiscal.info?.qr} />
                )
              }
            />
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
        open={dialog === "cancelReceipt"}
        onClose={() => setDialog(null)}
        onConfirm={voidReceipt}
        title={`Anular o recibo ${doc.number}?`}
        description="O recibo continua guardado, marcado como anulado e com o motivo. Os documentos que ele pagava voltam a ficar em aberto e o histórico deles regista a anulação."
        confirmLabel="Anular recibo"
        placeholder="Ex.: valor lançado no cliente errado"
      />
      <SendDocumentDialog
        open={dialog === "send"}
        onClose={() => setDialog(null)}
        onSent={(r) => {
          setDialog(null);
          toast({
            tone: "success",
            title: r.status === "sent" ? `Enviado para ${r.to}` : "Fica na fila de envio",
            description: r.status === "sent" ? undefined : "O email sai assim que o serviço responder. Não precisa de enviar de novo.",
          });
          void reload();
        }}
        documentId={doc.id}
        title={`${type.label.toLowerCase()} ${doc.number ?? ""}`.trim()}
        defaultTo={doc.draft.customer?.email ?? ""}
        defaultMessage={defaultEmailMessage(company, isReceipt ? "receipt" : "document")}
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
