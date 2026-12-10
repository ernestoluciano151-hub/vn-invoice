"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FilePen, Landmark, RefreshCw } from "lucide-react";
import { consultAtAgt, loadFiscalInfo } from "@/app/app/agt-actions";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { GlassButton } from "@/components/ui/button";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { AgtStatusBadge } from "@/components/invoicing/agt-status-badge";
import type { FiscalInfoView } from "@/modules/agt/submission/fiscal-info";
import { formatDateTime } from "./document-view";

const FISCAL_FAQ: FaqItem[] = [
  {
    question: "O que quer dizer cada estado?",
    answer:
      "A aguardar submissão: o documento ainda não foi enviado à AGT. Submetido: a AGT recebeu-o e ainda não deu o resultado. A aguardar validação: a AGT está a verificá-lo. Validado pela AGT: a AGT aceitou-o. Rejeitado: a AGT considerou-o inválido.",
  },
  {
    question: "O documento foi rejeitado. E agora?",
    answer:
      "Um documento rejeitado fica guardado como está e o número dele não volta a ser usado. Carregue em Corrigir com um documento novo: abrimos um rascunho do mesmo tipo, com o mesmo conteúdo e a data de hoje. Emende o que a AGT indicou e emita. O documento novo sai com outro número e indica qual foi o rejeitado. Só o proprietário e o administrador podem corrigir.",
  },
  {
    question: "O que é «Válido com penalização»?",
    answer:
      "Quer dizer que a AGT aceitou o documento, mas registou que foi comunicado com mais de 24 horas de atraso e sem contingência aprovada pela AGT. O documento continua válido.",
  },
  {
    question: "Para que serve Consultar na AGT?",
    answer:
      "Pergunta à AGT o estado deste documento e guarda a resposta. Se a AGT o tiver como válido, o estado passa a Validado. Se responder que não o conhece, o documento fica como está e o caso vai a revisão. Só o proprietário e o administrador podem consultar.",
  },
  {
    question: "O que são os códigos como E12?",
    answer:
      "São os códigos e as descrições que a AGT devolveu, tal como vieram. Ajudam a perceber o que corrigir e a pedir ajuda ao suporte.",
  },
  {
    question: "O que é o ambiente de testes da AGT?",
    answer:
      "É o ambiente onde a AGT recebe os documentos de ensaio, antes de o VN INVOICE estar certificado. O que lá entra serve só para testar a ligação.",
  },
];

const RESULT_LABEL = { V: "Válido", I: "Inválido" } as const;

export type FiscalInfoLoad = { status: "idle" | "loading" } | { status: "ready"; info: FiscalInfoView | null } | { status: "error"; error: string };

/** Lê a «Informação fiscal» do servidor (só com `enabled`); `reload` volta a ler depois de uma mudança. */
export function useFiscalInfo(documentId: string, enabled: boolean) {
  const [load, setLoad] = useState<FiscalInfoLoad>({ status: enabled ? "loading" : "idle" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadFiscalInfo(documentId).then((r) => {
      if (active) setLoad(r.ok ? { status: "ready", info: r.value } : { status: "error", error: r.error });
    });
    return () => {
      active = false;
    };
  }, [documentId, enabled, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { load, info: load.status === "ready" ? load.info : null, reload };
}

/** Estado do documento face à AGT. Só aparece em documentos com número da AGT; o resto fica como estava. */
export function FiscalInfoCard({
  documentId,
  load,
  onCorrect,
  correcting = false,
  onReload,
}: {
  documentId: string;
  load: FiscalInfoLoad;
  onCorrect?: () => void;
  correcting?: boolean;
  onReload?: () => void;
}) {
  const [consulting, setConsulting] = useState(false);
  const [consultNote, setConsultNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (load.status === "idle" || load.status === "loading" || (load.status === "ready" && !load.info)) return null;

  async function consult() {
    setConsulting(true);
    setConsultNote(null);
    const r = await consultAtAgt(documentId);
    setConsulting(false);
    setConsultNote(r.ok ? { ok: true, text: r.value } : { ok: false, text: r.error });
    if (r.ok) onReload?.();
  }

  return (
    <GlassCard aria-labelledby="fiscal-info-title" className="flex flex-col gap-3">
      <SectionHeader
        titleId="fiscal-info-title"
        icon={<Landmark className="size-5" />}
        title="Informação fiscal"
        action={<FaqButton items={FISCAL_FAQ} title="Dúvidas sobre a informação fiscal" />}
      />
      {load.status === "error" ? (
        <p role="alert" className="text-xs leading-relaxed text-danger-ink">
          {load.error}
        </p>
      ) : (
        load.status === "ready" &&
        load.info && (
          <FiscalInfoBody
            info={load.info}
            onCorrect={onCorrect}
            correcting={correcting}
            onConsult={consult}
            consulting={consulting}
            consultNote={consultNote}
          />
        )
      )}
    </GlassCard>
  );
}

function FiscalInfoBody({
  info,
  onCorrect,
  correcting,
  onConsult,
  consulting,
  consultNote,
}: {
  info: FiscalInfoView;
  onCorrect?: () => void;
  correcting: boolean;
  onConsult: () => void;
  consulting: boolean;
  consultNote: { ok: boolean; text: string } | null;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <AgtStatusBadge state={info.state} />
        {info.penalty && <StatusBadge tone="warning">Válido com penalização</StatusBadge>}
        {info.needsReview && <StatusBadge tone="warning">Em revisão</StatusBadge>}
        {info.environment === "homologation" && <StatusBadge tone="demo">Ambiente de testes da AGT</StatusBadge>}
      </div>
      <p className="text-xs leading-relaxed text-ink-muted">{info.explanation}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <dt className="text-ink-subtle">Número na AGT</dt>
        <dd className="tabular text-right font-semibold text-ink">{info.agtDocumentNo}</dd>
        {info.corrects && (
          <>
            <dt className="text-ink-subtle">Corrige o rejeitado</dt>
            <dd className="tabular text-right font-semibold">
              <Link href={`/app/invoices/${info.corrects.id}`} className="focus-ring rounded text-primary hover:underline">
                {info.corrects.agtDocumentNo ?? "Documento rejeitado"}
              </Link>
            </dd>
          </>
        )}
        {info.correctedBy && (
          <>
            <dt className="text-ink-subtle">Corrigido por</dt>
            <dd className="tabular text-right font-semibold">
              <Link href={`/app/invoices/${info.correctedBy.id}`} className="focus-ring rounded text-primary hover:underline">
                {info.correctedBy.number ?? "Rascunho de correcção"}
              </Link>
            </dd>
          </>
        )}
      </dl>
      {info.canConsult && (
        <GlassButton variant="glass" onClick={onConsult} disabled={consulting}>
          <RefreshCw aria-hidden className={consulting ? "size-4 animate-spin" : "size-4"} />
          {consulting ? "A consultar a AGT" : "Consultar na AGT"}
        </GlassButton>
      )}
      {consultNote && (
        <p role={consultNote.ok ? "status" : "alert"} className={consultNote.ok ? "text-xs leading-relaxed text-ink-muted" : "text-xs leading-relaxed text-danger-ink"}>
          {consultNote.text}
        </p>
      )}
      {info.canCorrect && onCorrect && (
        <GlassButton variant="accent" onClick={onCorrect} disabled={correcting}>
          <FilePen aria-hidden className="size-4" />
          Corrigir com um documento novo
        </GlassButton>
      )}

      {info.submissions.length > 0 && (
        <section aria-label="Envios à AGT" className="flex flex-col gap-2 border-t border-white/70 pt-3">
          <h3 className="text-xs font-bold text-ink">Envios à AGT</h3>
          <ul className="flex flex-col gap-2.5">
            {info.submissions.map((s, i) => (
              <li key={`${s.at}-${i}`} className="flex flex-col gap-1 text-xs">
                <p className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{s.statusLabel}</span>
                  {s.result && <StatusBadge tone={s.result === "V" ? "success" : "danger"}>{RESULT_LABEL[s.result]}</StatusBadge>}
                </p>
                <p className="text-[11px] text-ink-subtle">
                  {formatDateTime(s.at)}
                  {s.requestId ? ` · Pedido n.º ${s.requestId}` : ""}
                </p>
                {s.errors.length > 0 && (
                  <ul aria-label="Erros indicados pela AGT" className="flex flex-col gap-1 rounded-control bg-red-50/70 px-3 py-2">
                    {s.errors.map((e, j) => (
                      <li key={`${e.code}-${j}`} className="leading-relaxed text-danger-ink">
                        <span className="font-bold">{e.code}</span>
                        {e.description ? `: ${e.description}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {info.events.length > 0 && (
        <section aria-label="Histórico com a AGT" className="flex flex-col gap-2 border-t border-white/70 pt-3">
          <h3 className="text-xs font-bold text-ink">Histórico com a AGT</h3>
          <ol className="flex flex-col gap-1.5 text-xs">
            {info.events.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex flex-wrap justify-between gap-2">
                <span className="text-ink-muted">{e.label}</span>
                <span className="tabular text-[11px] text-ink-subtle">{formatDateTime(e.at)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
