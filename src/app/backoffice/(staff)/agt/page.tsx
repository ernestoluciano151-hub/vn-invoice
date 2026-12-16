import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { AgtReleaseButton } from "@/components/backoffice/agt-release-button";
import { PageHeader } from "@/components/layout/page-header";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { GlassCard } from "@/components/ui/glass-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { prisma } from "@/lib/server/prisma";
import { loadAgtConfig } from "@/modules/agt/config/environments";
import { environmentLabel } from "@/modules/agt/submission/review";
import { AGT_REVIEW_LIMIT, agtReviewView } from "@/modules/platform-admin/agt-review-store";
import { requirePlatformPermission } from "@/modules/platform-admin/guards";

export const metadata: Metadata = { title: "Revisão AGT" };

const DATE_TIME = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" });
const DAY = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const formatDay = (day: string) => DAY.format(new Date(`${day}T00:00:00.000Z`));

const FAQ: readonly FaqItem[] = [
  {
    question: "De onde vêm estes casos?",
    answer:
      "Da tarefa que fala com a AGT: os envios que ficaram sem resultado, as consultas que não confirmaram um documento e a lista diária dos documentos emitidos, comparada com os nossos.",
  },
  {
    question: "Posso resolver daqui?",
    answer:
      "Só um caso: um envio que nunca chegou à AGT pode voltar a ser enviado, com o botão «Voltar a enviar». O resto resolve-se sozinho: um documento sai da lista quando a AGT o confirma numa consulta, e um dia sai quando a lista desse dia fica completa. Nada aqui apaga registos.",
  },
  {
    question: "Quando posso voltar a enviar?",
    answer:
      "Quando o envio ficou sem resultado sem nunca chegar à AGT e, depois disso, uma consulta das últimas 24 horas mostrou que a AGT não conhece os documentos. A consulta diária faz essa verificação. Corrija primeiro o que falhou: se a AGT estava em baixo, espere que volte. O motivo fica na auditoria.",
  },
  {
    question: "O que é um envio parado por configuração?",
    answer:
      "A AGT recusou o pedido por um motivo que não é dos documentos: caminho ou credenciais errados, assinatura do software ou NIF. O pedido não é abandonado nem mandado para correcção: fica à espera e tenta de 30 em 30 minutos. Corrija a configuração do servidor e ele sai sozinho.",
  },
  {
    question: "Porque é que as diferenças da lista não desaparecem?",
    answer: "Ficam guardadas como foram encontradas, para haver prova. A página mostra os dias mais recentes primeiro.",
  },
  {
    question: "O que é mais grave?",
    answer:
      "Um número que só a AGT tem: pode haver outro programa ou outra pessoa a usar a mesma série. Logo a seguir, um documento que a AGT diz não conhecer.",
  },
];

function agtEnvironment(): string {
  try {
    return loadAgtConfig(process.env).environment;
  } catch {
    return "invalid";
  }
}

export default async function Page() {
  const actor = await requirePlatformPermission("agt.review.read");
  const canRelease = actor.can("agt.submission.release");
  const view = await agtReviewView(prisma);
  const environment = agtEnvironment();
  const off = environment === "disabled";

  return (
    <>
      <PageHeader
        title="Revisão AGT"
        help={<FaqButton items={FAQ} />}
        description={
          off
            ? "A AGT está desligada neste servidor. A página mostra o que ficou guardado de antes, se houver."
            : `O que a tarefa da AGT deixou por resolver. Ambiente deste servidor: ${environmentLabel(environment)}.`
        }
      />

      {view.total === 0 ? (
        <GlassCard>
          <p className="text-sm text-ink">Nada por rever.</p>
          <p className="mt-1 text-xs text-ink-muted">Sem envios parados ou sem resultado, consultas por confirmar, diferenças na lista nem dias por completar.</p>
        </GlassCard>
      ) : (
        <div className="grid gap-4">
          <Section title="Diferenças na lista diária" count={view.differences.length} empty="A lista da AGT bateu com os nossos documentos em todos os dias já vistos.">
            <Table head={["Empresa", "Dia", "Documento", "Diferença", "Visto em"]}>
              {view.differences.map((d, i) => (
                <tr key={`${d.tenantId}-${d.documentDate}-${d.documentNo}-${i}`} className="border-b border-white/60 align-top last:border-0">
                  <CompanyCell tenantId={d.tenantId} name={d.companyName} sub={`NIF ${d.taxRegistrationNumber} · ${d.environmentLabel}`} />
                  <td className="px-3 py-2 whitespace-nowrap">{formatDay(d.documentDate)}</td>
                  <td className="px-3 py-2 font-mono">{d.documentNo}</td>
                  <td className="px-3 py-2">
                    <StatusBadge tone={d.tone}>{d.label}</StatusBadge>
                    <span className="mt-1 block text-ink-muted">{d.detail}</span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-muted">{DATE_TIME.format(d.listedAt)}</td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="Documentos que a AGT não confirmou" count={view.unconfirmed.length} empty="Todas as consultas recentes confirmaram os documentos.">
            <Table head={["Empresa", "Documento", "Resultado da consulta", "Erros oficiais", "Consultado em"]}>
              {view.unconfirmed.map((u) => (
                <tr key={`${u.tenantId}-${u.documentNo}`} className="border-b border-white/60 align-top last:border-0">
                  <CompanyCell tenantId={u.tenantId} name={u.companyName} sub={u.environmentLabel} />
                  <td className="px-3 py-2">
                    <span className="font-mono">{u.documentNo}</span>
                    <span className="block text-ink-muted">{u.stateLabel}</span>
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge tone={u.tone}>{u.label}</StatusBadge>
                    <span className="mt-1 block text-ink-muted">{u.explanation}</span>
                  </td>
                  <td className="px-3 py-2">
                    {u.errors.length === 0 ? (
                      <span className="text-ink-muted">Sem erros na resposta</span>
                    ) : (
                      <ul className="space-y-1">
                        {u.errors.map((e, i) => (
                          <li key={i}>
                            <span className="font-mono font-semibold">{e.code}</span> {e.description}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-muted">
                    {DATE_TIME.format(u.checkedAt)}
                    <span className="block">{u.origin}</span>
                  </td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="Envios parados por configuração" count={view.paused.length} empty="Nenhum envio está parado por um erro de configuração.">
            <Table head={["Empresa", "Pedido", "Motivo", "Documentos", "Última tentativa"]}>
              {view.paused.map((p) => (
                <tr key={p.submissionUuid} className="border-b border-white/60 align-top last:border-0">
                  <CompanyCell tenantId={p.tenantId} name={p.companyName} sub={`NIF ${p.taxRegistrationNumber} · ${p.environmentLabel}`} />
                  <td className="px-3 py-2">
                    <span className="font-mono">{p.submissionUuid.slice(0, 8)}</span>
                    <span className="block text-ink-muted">{p.attempts}</span>
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge tone="danger">{p.reason}</StatusBadge>
                    <span className="mt-1 block text-ink-muted">Corrija a configuração do servidor; o pedido sai sozinho na tentativa seguinte.</span>
                  </td>
                  <td className="px-3 py-2">{p.documents}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-muted">{DATE_TIME.format(p.lastAttemptAt)}</td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="Envios sem resultado" count={view.abandoned.length} empty="Todos os envios tiveram resultado ou já foram resolvidos pela consulta.">
            <Table head={["Empresa", "Pedido", "Documentos à espera", "Tentativas", "O que fazer"]}>
              {view.abandoned.map((s) => (
                <tr key={s.submissionUuid} className="border-b border-white/60 align-top last:border-0">
                  <CompanyCell tenantId={s.tenantId} name={s.companyName} sub={`NIF ${s.taxRegistrationNumber} · ${s.environmentLabel}`} />
                  <td className="px-3 py-2">
                    <span className="font-mono">{s.submissionUuid.slice(0, 8)}</span>
                    <span className="block text-ink-muted">{s.requestId ? `requestID ${s.requestId}` : "Sem requestID da AGT"}</span>
                  </td>
                  <td className="px-3 py-2">
                    <ul className="space-y-0.5">
                      {s.waiting.map((d) => (
                        <li key={d.documentNo}>
                          <span className="font-mono">{d.documentNo}</span> <span className="text-ink-muted">{d.stateLabel}</span>
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="px-3 py-2 text-ink-muted">
                    {s.attempts}
                    <span className="block">Criado em {DATE_TIME.format(s.createdAt)}</span>
                  </td>
                  <td className="max-w-[18rem] px-3 py-2">
                    <span className="block text-ink-muted">{s.release.note}</span>
                    {s.release.allowed && canRelease && (
                      <span className="mt-2 block">
                        <AgtReleaseButton tenantId={s.tenantId} submissionUuid={s.submissionUuid} documents={s.waiting.length} />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </Section>

          <Section title="Dias da lista por completar" count={view.pendingDays.length} empty="Todos os dias pedidos ficaram completos.">
            <Table head={["Empresa", "Dia", "Último motivo", "Tentativas", "Última tentativa"]}>
              {view.pendingDays.map((p) => (
                <tr key={`${p.tenantId}-${p.taxRegistrationNumber}-${p.documentDate}`} className="border-b border-white/60 align-top last:border-0">
                  <CompanyCell tenantId={p.tenantId} name={p.companyName} sub={`NIF ${p.taxRegistrationNumber} · ${p.environmentLabel}`} />
                  <td className="px-3 py-2 whitespace-nowrap">{formatDay(p.documentDate)}</td>
                  <td className="px-3 py-2">{p.lastReason}</td>
                  <td className="px-3 py-2">{p.attempts}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-muted">{DATE_TIME.format(p.lastAt)}</td>
                </tr>
              ))}
            </Table>
          </Section>
          <p className="px-1 text-xs text-slate-400">Cada lista mostra no máximo os {AGT_REVIEW_LIMIT} casos mais recentes.</p>
        </div>
      )}
    </>
  );
}

function Section({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <GlassCard className="overflow-x-auto">
      <h2 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-ink">
        {title}
        <StatusBadge tone={count > 0 ? "warning" : "success"} dot={false}>
          {count}
        </StatusBadge>
      </h2>
      {count === 0 ? <p className="text-xs text-ink-muted">{empty}</p> : children}
    </GlassCard>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table className="w-full min-w-[760px] text-left text-xs text-ink">
      <thead className="text-ink-muted">
        <tr className="border-b border-white/60">
          {head.map((h) => (
            <th key={h} className="px-3 py-2 font-semibold">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function CompanyCell({ tenantId, name, sub }: { tenantId: string; name: string; sub: string }) {
  return (
    <td className="px-3 py-2">
      <Link href={`/backoffice/empresas/${tenantId}`} className="font-semibold text-ink hover:underline">
        {name}
      </Link>
      <span className="block text-ink-muted">{sub}</span>
    </td>
  );
}
