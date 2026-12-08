"use client";

import { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { loadFiscalInfo } from "@/app/app/agt-actions";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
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
      "Um documento rejeitado fica guardado como está e o número dele não volta a ser usado. A correcção faz-se com um documento novo, com outro número, que indica qual foi o documento rejeitado.",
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

type Load = { status: "loading" } | { status: "ready"; info: FiscalInfoView | null } | { status: "error"; error: string };

/** Estado do documento face à AGT. Só aparece em documentos com número da AGT; o resto fica como estava. */
export function FiscalInfoCard({ documentId }: { documentId: string }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });

  useEffect(() => {
    let active = true;
    void loadFiscalInfo(documentId).then((r) => {
      if (active) setLoad(r.ok ? { status: "ready", info: r.value } : { status: "error", error: r.error });
    });
    return () => {
      active = false;
    };
  }, [documentId]);

  if (load.status === "loading" || (load.status === "ready" && !load.info)) return null;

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
        <FiscalInfoBody info={load.info!} />
      )}
    </GlassCard>
  );
}

function FiscalInfoBody({ info }: { info: FiscalInfoView }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <AgtStatusBadge state={info.state} />
        {info.environment === "homologation" && <StatusBadge tone="demo">Ambiente de testes da AGT</StatusBadge>}
      </div>
      <p className="text-xs leading-relaxed text-ink-muted">{info.explanation}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <dt className="text-ink-subtle">Número na AGT</dt>
        <dd className="tabular text-right font-semibold text-ink">{info.agtDocumentNo}</dd>
      </dl>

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
