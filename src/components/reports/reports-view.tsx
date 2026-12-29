import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart3, Download, FileJson, FileText, Percent, Users, Wallet } from "lucide-react";
import { cn } from "@/lib/cn";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import { StatTile } from "@/components/dashboard/stat-tile";
import type { AgingBucket, Range } from "@/modules/documents/domain/insights";
import {
  REPORT_GROUP_LABELS,
  type CustomerRow,
  type GroupTotal,
  type PeriodSummary,
  type ReportRow,
  type TaxRow,
} from "@/modules/documents/domain/reports";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { formatDecimal, formatMoney } from "@/modules/invoicing/domain/money";

export const REPORT_VIEWS = [
  { key: "summary", label: "Resumo", icon: BarChart3 },
  { key: "documents", label: "Documentos", icon: FileText },
  { key: "taxes", label: "Impostos", icon: Percent },
  { key: "customers", label: "Clientes", icon: Users },
  { key: "receivables", label: "Em aberto", icon: Wallet },
] as const;
export type ReportViewKey = (typeof REPORT_VIEWS)[number]["key"];

const REPORTS_FAQ: FaqItem[] = [
  {
    question: "De onde vêm estes números?",
    answer:
      "Dos documentos emitidos, com os valores que ficaram gravados no momento da emissão. Os relatórios não voltam a calcular impostos: mostram o que está nos documentos.",
  },
  {
    question: "Porque é que as pró-formas aparecem à parte?",
    answer: "A pró-forma é uma proposta, sem valor fiscal. Aparece para acompanhar o que propôs, mas nunca soma ao facturado nem ao IVA.",
  },
  {
    question: "Como entram as notas de crédito?",
    answer: "Com valor negativo, na data em que foram emitidas. Assim o facturado e o IVA do período já vêm líquidos das correcções.",
  },
  {
    question: "E os documentos anulados?",
    answer: "Aparecem na lista, marcados como anulados, para ficar o registo. Não entram em nenhum total.",
  },
  {
    question: "Qual é a diferença entre exportar em CSV e em JSON?",
    answer:
      "O CSV é uma lista para abrir no Excel, com uma linha por documento. O JSON traz cada documento completo, com o cliente, os artigos e os impostos, e serve para guardar ou para usar noutro programa. As pró-formas vão marcadas como documentos sem valor fiscal.",
  },
  {
    question: "Isto substitui o SAF-T ou a declaração de IVA?",
    answer:
      "Não. São relatórios de gestão para acompanhar a empresa. O ficheiro SAF-T (AO) só será disponibilizado depois de confirmados os requisitos oficiais.",
  },
  {
    question: "Porque está quase tudo a zero?",
    answer: "A emissão de facturas abre quando o VN INVOICE estiver validado pela AGT. Até lá, os relatórios mostram sobretudo as pró-formas.",
  },
];

const CELL = "px-3 py-2.5";
const NUM = "tabular px-3 py-2.5 text-right";

function rangeQuery(range: Range, view?: ReportViewKey) {
  const q = new URLSearchParams({ de: range.from, ate: range.to });
  if (view && view !== "summary") q.set("vista", view);
  return q.toString();
}

function Table({ caption, head, children, foot, minWidth = "min-w-[640px]" }: { caption: string; head: ReactNode; children: ReactNode; foot?: ReactNode; minWidth?: string }) {
  return (
    <div className="overflow-x-auto rounded-control border border-white/80 bg-white/35">
      <table className={cn("w-full border-collapse text-left text-xs", minWidth)}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">{head}</tr>
        </thead>
        <tbody className="divide-y divide-white/60">{children}</tbody>
        {foot && <tfoot className="border-t-2 border-white/80 font-bold text-ink">{foot}</tfoot>}
      </table>
    </div>
  );
}

export function ReportsView({
  today,
  range,
  rangeError,
  view,
  presets,
  canExport,
  summary,
  rows,
  groups,
  taxes,
  customers,
  aging,
}: {
  today: string;
  range: Range;
  rangeError: string | null;
  view: ReportViewKey;
  presets: { key: string; label: string; range: Range }[];
  canExport: boolean;
  summary: PeriodSummary;
  rows: ReportRow[];
  groups: GroupTotal[];
  taxes: TaxRow[];
  customers: CustomerRow[];
  aging: AgingBucket[];
}) {
  const period = range.from === range.to ? formatDateIso(range.from) : `${formatDateIso(range.from)} a ${formatDateIso(range.to)}`;

  return (
    <>
      <PageHeader
        title="Relatórios"
        description={`Período: ${period}`}
        help={<FaqButton items={REPORTS_FAQ} />}
        actions={
          canExport && (
            <div className="flex flex-wrap gap-2">
              <a href={`/api/reports/documents?${rangeQuery(range)}`} className={buttonClasses("glass")} download>
                <Download aria-hidden className="size-4" />
                Exportar documentos (CSV)
              </a>
              <a href={`/api/reports/documents?${rangeQuery(range)}&formato=json`} className={buttonClasses("glass")} download>
                <FileJson aria-hidden className="size-4" />
                Exportar documentos (JSON)
              </a>
            </div>
          )
        }
      />

      <GlassCard className="mb-4">
        <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Período do relatório">
          {view !== "summary" && <input type="hidden" name="vista" value={view} />}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="report-from" className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              De
            </label>
            <input id="report-from" name="de" type="date" defaultValue={range.from} max={today} required className="glass-input min-h-10 rounded-control px-3 py-2 text-sm font-semibold sm:text-xs" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="report-to" className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              Até
            </label>
            <input id="report-to" name="ate" type="date" defaultValue={range.to} required className="glass-input min-h-10 rounded-control px-3 py-2 text-sm font-semibold sm:text-xs" />
          </div>
          <button type="submit" className={buttonClasses("accent")}>
            Ver período
          </button>
          <nav aria-label="Períodos rápidos" className="flex flex-wrap gap-1.5">
            {presets.map((p) => {
              const active = p.range.from === range.from && p.range.to === range.to;
              return (
                <Link
                  key={p.key}
                  href={`/app/reports?${rangeQuery(p.range, view)}`}
                  aria-current={active ? "true" : undefined}
                  className={buttonClasses(active ? "dark" : "ghost", "sm")}
                >
                  {p.label}
                </Link>
              );
            })}
          </nav>
        </form>
        {rangeError && (
          <p role="alert" className="mt-3 text-xs font-semibold text-danger-ink">
            {rangeError} A mostrar o mês corrente.
          </p>
        )}
      </GlassCard>

      <nav aria-label="Relatórios" className="mb-4 flex flex-wrap gap-1.5">
        {REPORT_VIEWS.map(({ key, label, icon: Icon }) => (
          <Link
            key={key}
            href={`/app/reports?${rangeQuery(range, key)}`}
            aria-current={view === key ? "page" : undefined}
            className={buttonClasses(view === key ? "accent" : "glass", "sm")}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </Link>
        ))}
      </nav>

      {view === "summary" && <SummaryView summary={summary} groups={groups} />}
      {view === "documents" && <DocumentsView rows={rows} groups={groups} />}
      {view === "taxes" && <TaxesView taxes={taxes} summary={summary} />}
      {view === "customers" && <CustomersView customers={customers} />}
      {view === "receivables" && <ReceivablesView aging={aging} today={today} />}
    </>
  );
}

function SummaryView({ summary, groups }: { summary: PeriodSummary; groups: GroupTotal[] }) {
  return (
    <>
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Facturado" value={formatMoney(summary.billedTotal)} hint={`Sem IVA: ${formatMoney(summary.billedNet)}`} />
        <StatTile label="IVA liquidado" value={formatMoney(summary.billedTax)} hint="Líquido de notas de crédito" />
        <StatTile label="Recebido" value={formatMoney(summary.received)} hint="Recibos e facturas-recibo do período" />
        <StatTile
          label="Pró-formas"
          value={formatMoney(summary.proformaTotal)}
          hint={`${summary.proformaCount} ${summary.proformaCount === 1 ? "emitida" : "emitidas"}, sem valor fiscal`}
        />
      </div>
      <GlassCard>
        <SectionHeader icon={<FileText className="size-5" />} title="Por tipo de documento" description="Só documentos emitidos; os anulados não contam." />
        <div className="mt-4">
          {groups.length === 0 ? (
            <EmptyState title="Sem documentos neste período" description="Escolha outro período ou emita o primeiro documento." />
          ) : (
            <Table
              caption="Totais por tipo de documento"
              head={
                <>
                  <th scope="col" className={CELL}>Grupo</th>
                  <th scope="col" className={NUM}>Documentos</th>
                  <th scope="col" className={NUM}>Sem IVA</th>
                  <th scope="col" className={NUM}>IVA</th>
                  <th scope="col" className={NUM}>Total</th>
                </>
              }
            >
              {groups.map((g) => (
                <tr key={g.group}>
                  <th scope="row" className={cn(CELL, "font-semibold text-ink")}>{REPORT_GROUP_LABELS[g.group]}</th>
                  <td className={NUM}>{g.count}</td>
                  <td className={NUM}>{g.group === "receipt" ? "" : formatMoney(g.net)}</td>
                  <td className={NUM}>{g.group === "receipt" ? "" : formatMoney(g.tax)}</td>
                  <td className={cn(NUM, "font-bold text-ink")}>{formatMoney(g.total)}</td>
                </tr>
              ))}
            </Table>
          )}
        </div>
        {summary.cancelledCount > 0 && (
          <p className="mt-3 text-xs text-ink-subtle">
            {summary.cancelledCount} {summary.cancelledCount === 1 ? "documento anulado" : "documentos anulados"} neste período, fora dos totais.
          </p>
        )}
      </GlassCard>
    </>
  );
}

function DocumentsView({ rows, groups }: { rows: ReportRow[]; groups: GroupTotal[] }) {
  return (
    <GlassCard>
      <SectionHeader icon={<FileText className="size-5" />} title="Documentos do período" description="Por data de emissão. A nota de crédito entra com valor negativo." />
      <div className="mt-4">
        {rows.length === 0 ? (
          <EmptyState title="Sem documentos neste período" description="Escolha outro período." />
        ) : (
          <Table
            caption="Documentos do período"
            minWidth="min-w-[860px]"
            head={
              <>
                <th scope="col" className={CELL}>Data</th>
                <th scope="col" className={CELL}>Documento</th>
                <th scope="col" className={CELL}>Cliente</th>
                <th scope="col" className={NUM}>Sem IVA</th>
                <th scope="col" className={NUM}>IVA</th>
                <th scope="col" className={NUM}>Total</th>
                <th scope="col" className={CELL}>Estado</th>
              </>
            }
            foot={groups.map((g) => (
              <tr key={g.group}>
                <th scope="row" colSpan={3} className={CELL}>{REPORT_GROUP_LABELS[g.group]} ({g.count})</th>
                <td className={NUM}>{g.group === "receipt" ? "" : formatMoney(g.net)}</td>
                <td className={NUM}>{g.group === "receipt" ? "" : formatMoney(g.tax)}</td>
                <td className={NUM}>{formatMoney(g.total)}</td>
                <td />
              </tr>
            ))}
          >
            {rows.map((r) => (
              <tr key={r.id} className={cn(r.cancelled && "text-ink-faint")}>
                <td className="tabular px-3 py-2.5 text-ink-muted">{formatDateIso(r.issueDate)}</td>
                <td className={CELL}>
                  <Link href={`/app/invoices/${r.id}`} className="focus-ring flex flex-col rounded">
                    <span className="tabular font-bold text-ink">{r.number}</span>
                    <span className="text-[11px] text-ink-subtle">{r.typeLabel}</span>
                  </Link>
                </td>
                <td className={CELL}>
                  <span className="flex flex-col">
                    <span className="font-semibold text-ink">{r.customerName || "Sem cliente"}</span>
                    {r.customerTaxId && <span className="tabular text-[11px] text-ink-subtle">NIF {r.customerTaxId}</span>}
                  </span>
                </td>
                <td className={NUM}>{r.net === null ? "" : formatMoney(r.net)}</td>
                <td className={NUM}>{r.tax === null ? "" : formatMoney(r.tax)}</td>
                <td className={cn(NUM, "font-bold", r.cancelled ? "line-through" : "text-ink")}>{formatMoney(r.total)}</td>
                <td className={CELL}>
                  {r.cancelled ? (
                    <StatusBadge tone="danger">Anulado</StatusBadge>
                  ) : r.group === "proforma" ? (
                    <StatusBadge tone="info">Sem valor fiscal</StatusBadge>
                  ) : (
                    <StatusBadge tone="success">Emitido</StatusBadge>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </GlassCard>
  );
}

function TaxesView({ taxes, summary }: { taxes: TaxRow[]; summary: PeriodSummary }) {
  return (
    <GlassCard>
      <SectionHeader
        icon={<Percent className="size-5" />}
        title="IVA por taxa"
        description="Somado a partir do quadro de impostos de cada documento fiscal, como ficou na emissão."
      />
      <div className="mt-4">
        {taxes.length === 0 ? (
          <EmptyState title="Sem documentos fiscais neste período" description="As pró-formas não têm valor fiscal e não entram aqui." />
        ) : (
          <Table
            caption="IVA por taxa"
            head={
              <>
                <th scope="col" className={CELL}>Taxa</th>
                <th scope="col" className={NUM}>Percentagem</th>
                <th scope="col" className={NUM}>Documentos</th>
                <th scope="col" className={NUM}>Base</th>
                <th scope="col" className={NUM}>IVA</th>
              </>
            }
            foot={
              <tr>
                <th scope="row" colSpan={3} className={CELL}>Total</th>
                <td className={NUM}>{formatMoney(summary.billedNet)}</td>
                <td className={NUM}>{formatMoney(summary.billedTax)}</td>
              </tr>
            }
          >
            {taxes.map((t) => (
              <tr key={`${t.taxRateId}|${t.ratePercent}`}>
                <th scope="row" className={cn(CELL, "font-semibold text-ink")}>{t.label}</th>
                <td className={NUM}>{formatDecimal(t.ratePercent)} %</td>
                <td className={NUM}>{t.documents}</td>
                <td className={NUM}>{formatMoney(t.base)}</td>
                <td className={cn(NUM, "font-bold text-ink")}>{formatMoney(t.tax)}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-subtle">Relatório de gestão. Não substitui a declaração periódica de IVA nem o SAF-T (AO).</p>
    </GlassCard>
  );
}

function CustomersView({ customers }: { customers: CustomerRow[] }) {
  return (
    <GlassCard>
      <SectionHeader icon={<Users className="size-5" />} title="Facturado por cliente" description="Documentos fiscais do período e o que cada cliente deve hoje." />
      <div className="mt-4">
        {customers.length === 0 ? (
          <EmptyState title="Sem facturação neste período" description="Os clientes aparecem aqui quando houver documentos fiscais emitidos." />
        ) : (
          <Table
            caption="Facturado por cliente"
            minWidth="min-w-[720px]"
            head={
              <>
                <th scope="col" className={CELL}>Cliente</th>
                <th scope="col" className={NUM}>Documentos</th>
                <th scope="col" className={NUM}>Sem IVA</th>
                <th scope="col" className={NUM}>IVA</th>
                <th scope="col" className={NUM}>Total</th>
                <th scope="col" className={NUM}>Em aberto hoje</th>
              </>
            }
          >
            {customers.map((c) => (
              <tr key={c.key}>
                <th scope="row" className={CELL}>
                  <span className="flex flex-col">
                    <span className="font-semibold text-ink">{c.name || "Sem nome"}</span>
                    {c.taxId && <span className="tabular text-[11px] font-normal text-ink-subtle">NIF {c.taxId}</span>}
                  </span>
                </th>
                <td className={NUM}>{c.documents}</td>
                <td className={NUM}>{formatMoney(c.net)}</td>
                <td className={NUM}>{formatMoney(c.tax)}</td>
                <td className={cn(NUM, "font-bold text-ink")}>{formatMoney(c.total)}</td>
                <td className={NUM}>{formatMoney(c.openToday)}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </GlassCard>
  );
}

function ReceivablesView({ aging, today }: { aging: AgingBucket[]; today: string }) {
  const total = aging.reduce((s, b) => s + b.count, 0);
  return (
    <GlassCard>
      <SectionHeader icon={<Wallet className="size-5" />} title="Em aberto por antiguidade" description={`Situação a ${formatDateIso(today)}, em todos os documentos, sem depender do período.`} />
      <div className="mt-4">
        {total === 0 ? (
          <EmptyState title="Nada em aberto" description="Não há facturas emitidas por receber." />
        ) : (
          <Table
            caption="Em aberto por antiguidade"
            minWidth="min-w-[480px]"
            head={
              <>
                <th scope="col" className={CELL}>Vencimento</th>
                <th scope="col" className={NUM}>Documentos</th>
                <th scope="col" className={NUM}>Valor</th>
              </>
            }
          >
            {aging.map((b) => (
              <tr key={b.key}>
                <th scope="row" className={cn(CELL, "font-semibold text-ink")}>{b.label}</th>
                <td className={NUM}>{b.count}</td>
                <td className={cn(NUM, "font-bold text-ink")}>{formatMoney(b.amount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </GlassCard>
  );
}
