"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  FileDown,
  FilePlus2,
  FileText,
  FolderOpen,
  Hourglass,
  LineChart,
  ListChecks,
  Package,
  Sigma,
  UserPlus,
  Users,
  Wallet,
  Zap,
  History,
} from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassLinkButton } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/cn";
import { Money, ZERO, formatMoney } from "@/modules/invoicing/domain/money";
import { formatDateIso } from "@/modules/invoicing/config/commercial-terms";
import { getDocumentType } from "@/modules/invoicing/config/document-types";
import { displayStatus, validityDaysLeft } from "@/modules/documents/domain/lifecycle";
import { companyIssueErrors } from "@/modules/documents/domain/snapshot";
import { SETTLEABLE_TYPES, isIssued, settlement } from "@/modules/documents/domain/settlement";
import {
  aging,
  billed,
  change,
  monthlySeries,
  previousYear,
  quarterSummary,
  received,
  topDebtors,
  type Range,
} from "@/modules/documents/domain/insights";
import { useDocuments } from "@/components/documents/use-documents";
import { documentTotals } from "@/components/documents/document-view";
import { useCompanySettings } from "@/components/settings/use-company-settings";
import { useCustomerBook } from "@/components/customers/use-customer-book";
import { useItemCatalog } from "@/components/products/use-item-catalog";
import { StatTile } from "./stat-tile";
import { MonthlyChart } from "./monthly-chart";

/** Cor única das barras de magnitude (antiguidade e devedores): slot 1 da paleta validada. */
const BAR = "#2a78d6";

const DASHBOARD_FAQ: FaqItem[] = [
  {
    question: "O que conta como facturado?",
    answer:
      "Facturas, facturas-recibo, facturas globais, facturas de adiantamento e notas de débito emitidas, pela data de emissão, menos as notas de crédito. Pró-formas, rascunhos e documentos anulados ficam de fora. A mesma regra serve para hoje, o mês, o ano, o gráfico e o quadro por trimestre, por isso os números batem certo entre si.",
  },
  {
    question: "E o recebido?",
    answer: "Os recibos emitidos contam pela data do recibo, não pela data da factura. As facturas-recibo contam no dia em que foram emitidas.",
  },
  {
    question: "Com o que é comparado?",
    answer: "Com o mesmo período do ano passado: o mês até hoje contra o mesmo mês até ao mesmo dia, e o ano até hoje contra o ano anterior até à mesma data.",
  },
  {
    question: "O quadro por trimestre serve para a declaração do IVA?",
    answer: "Serve para acompanhar o negócio. A declaração segue as regras da AGT e deve ser preparada com o seu contabilista.",
  },
  {
    question: "Porque está tudo a zero?",
    answer: "Estes números vêm dos documentos fiscais emitidos, e a emissão abre quando o VN INVOICE estiver validado pela AGT. Até lá contam só as pró-formas.",
  },
];

type Metric = "billed" | "received";
const METRIC_LABEL: Record<Metric, string> = { billed: "Facturado", received: "Recebido" };

const MONTH_NAMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Visão geral calculada a partir dos documentos, clientes e itens guardados. */
export function DashboardOverview({ today }: { today: string }) {
  const hydrated = useHydrated();
  const { documents } = useDocuments();
  const { company } = useCompanySettings();
  const { customers } = useCustomerBook();
  const { items } = useItemCatalog();
  const [metric, setMetric] = useState<Metric>("billed");

  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  const data = useMemo(() => {
    const issued = documents.filter(isIssued);
    const pending = issued.filter((d) => d.type === "proforma" && d.response === "pending" && !d.links.some((l) => l.relation === "converted_to"));
    const pendingValue = pending.reduce((s, d) => s.plus(d.totals?.total ?? "0"), ZERO);
    const expiring = pending
      .map((doc) => ({ doc, days: validityDaysLeft(doc, today) }))
      .filter((r): r is { doc: (typeof r)["doc"]; days: number } => r.days !== null && r.days <= 3)
      .sort((a, b) => a.days - b.days);

    const open = issued.filter((d) => SETTLEABLE_TYPES.includes(d.type)).map((d) => ({ doc: d, open: new Money(settlement(d, documents).open) }));
    const openTotal = open.reduce((s, r) => s.plus(r.open), ZERO);
    const overdueCount = open.filter((r) => r.open.gt(0) && r.doc.draft.dueDate < today).length;

    const monthRange: Range = { from: `${today.slice(0, 7)}-01`, to: today };
    const drafts = documents.filter((d) => d.status === "draft");
    const recent = [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
    return {
      pending,
      pendingValue,
      expiring,
      openTotal,
      overdueCount,
      receivedThisMonth: received(documents, monthRange),
      drafts,
      recent,
      aging: aging(documents, today),
      debtors: topDebtors(documents, today),
      quarters: quarterSummary(documents, year),
    };
  }, [documents, today, year]);

  const periods = useMemo(() => {
    const measure = (r: Range) => (metric === "billed" ? billed(documents, r).total : received(documents, r));
    const ranges: { label: string; range: Range; compare: boolean }[] = [
      { label: "Hoje", range: { from: today, to: today }, compare: false },
      { label: "Este mês", range: { from: `${today.slice(0, 7)}-01`, to: today }, compare: true },
      { label: "Este ano", range: { from: `${year}-01-01`, to: today }, compare: true },
    ];
    return ranges.map(({ label, range, compare }) => {
      const value = measure(range);
      return { label, value, delta: compare ? change(value, measure(previousYear(range))) : undefined };
    });
  }, [documents, metric, today, year]);

  const series = useMemo(
    () => ({ current: monthlySeries(documents, year, metric), previous: monthlySeries(documents, year - 1, metric) }),
    [documents, metric, year],
  );

  const setup = [
    { done: companyIssueErrors(company).length === 0, label: "Dados da empresa completos", href: "/app/settings" },
    { done: customers.length > 0, label: "Primeiro cliente", href: "/app/customers" },
    { done: items.length > 0, label: "Primeiro produto ou serviço", href: "/app/products" },
    { done: documents.some(isIssued), label: "Primeira pró-forma emitida", href: "/app/invoices/new?tipo=proforma" },
  ];
  const setupLeft = setup.filter((s) => !s.done).length;

  const header = (
    <PageHeader
      title={company.name ? `Olá, ${company.name}` : "Dashboard"}
      description="O que está pendente hoje e como vai a facturação."
      help={<FaqButton items={DASHBOARD_FAQ} title="Como são feitas estas contas" />}
      actions={
        <div className="flex flex-wrap gap-2">
          <GlassLinkButton href="/app/invoices/new?tipo=proforma">
            <FileText aria-hidden className="size-4 text-primary" />
            Nova pró-forma
          </GlassLinkButton>
          <GlassLinkButton href="/app/invoices/new" variant="accent">
            <FilePlus2 aria-hidden className="size-4" />
            Novo documento
          </GlassLinkButton>
        </div>
      }
    />
  );
  if (!hydrated) {
    return (
      <>
        {header}
        <LoadingState label="A preparar o resumo…" />
      </>
    );
  }

  const agingMax = data.aging.reduce((m, b) => (new Money(b.amount).gt(m) ? new Money(b.amount) : m), ZERO);
  const quartersTotal = data.quarters.reduce(
    (t, q) => ({ billed: t.billed.plus(q.billed), net: t.net.plus(q.net), tax: t.tax.plus(q.tax), received: t.received.plus(q.received) }),
    { billed: ZERO, net: ZERO, tax: ZERO, received: ZERO },
  );
  const currentQuarter = Math.ceil(month / 3);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}

      {setupLeft > 0 && (
        <GlassCard aria-labelledby="setup-title" className="flex flex-col gap-3">
          <SectionHeader
            titleId="setup-title"
            icon={<ListChecks className="size-5" />}
            title="Para começar"
            description={setupLeft === 1 ? "Falta um passo." : `Faltam ${setupLeft} passos.`}
          />
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {setup.map((s) => (
              <li key={s.label}>
                <Link
                  href={s.href}
                  className={cn(
                    "focus-ring glass-subtle flex items-center gap-2.5 rounded-control px-3.5 py-3 text-xs font-semibold",
                    s.done ? "text-ink-subtle" : "text-ink hover:bg-white/60",
                  )}
                >
                  {s.done ? <CheckCircle2 aria-hidden className="size-4 text-success" /> : <Circle aria-hidden className="size-4 text-ink-faint" />}
                  <span>
                    {s.label}
                    <span className="sr-only">{s.done ? " (feito)" : " (por fazer)"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Por receber"
          value={formatMoney(data.openTotal)}
          hint={data.overdueCount ? `${data.overdueCount} ${data.overdueCount === 1 ? "documento vencido" : "documentos vencidos"}` : "Nada vencido"}
          tone={data.overdueCount ? "danger" : undefined}
          action={
            data.openTotal.gt(0) && (
              <Link href="/app/payments" className="focus-ring rounded text-xs font-bold text-primary hover:underline">
                Ver pagamentos
              </Link>
            )
          }
        />
        <StatTile label="Recebido este mês" value={formatMoney(data.receivedThisMonth)} hint="Recibos e facturas-recibo emitidos" />
        <StatTile
          label="Pró-formas à espera"
          value={formatMoney(data.pendingValue)}
          hint={
            data.expiring.length
              ? `${data.pending.length} à espera de resposta, ${data.expiring.length} a terminar a validade`
              : `${data.pending.length} à espera de resposta do cliente`
          }
          tone={data.expiring.length ? "warning" : undefined}
        />
        <StatTile
          label="Rascunhos"
          value={String(data.drafts.length)}
          hint={data.drafts.length ? "Por terminar ou à espera da emissão" : "Nenhum por terminar"}
          action={
            data.drafts.length > 0 && (
              <Link href="/app/invoices" className="focus-ring rounded text-xs font-bold text-primary hover:underline">
                Ver documentos
              </Link>
            )
          }
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        <GlassCard aria-labelledby="billing-title" className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <SectionHeader
            titleId="billing-title"
            icon={<LineChart className="size-5" />}
            title={metric === "billed" ? "Facturação" : "Recebimentos"}
            description={metric === "billed" ? "Líquida de notas de crédito, comparada com o ano passado" : "Pela data do recibo, comparada com o ano passado"}
            action={
              <div role="group" aria-label="O que mostrar" className="glass-subtle flex rounded-control p-0.5">
                {(["billed", "received"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={metric === m}
                    onClick={() => setMetric(m)}
                    className={cn(
                      "focus-ring rounded-[10px] px-3 py-1.5 text-xs font-bold transition-colors",
                      metric === m ? "bg-white text-ink shadow-sm" : "text-ink-subtle hover:text-ink",
                    )}
                  >
                    {METRIC_LABEL[m]}
                  </button>
                ))}
              </div>
            }
          />
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {periods.map((p) => (
              <div key={p.label} className="glass-subtle flex flex-col gap-0.5 rounded-control px-3.5 py-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">{p.label}</dt>
                <dd className="tabular font-display text-lg font-extrabold leading-tight text-ink">{formatMoney(p.value)}</dd>
                <dd className="text-[11px] text-ink-subtle">
                  {p.delta === undefined
                    ? formatDateIso(today)
                    : p.delta === null
                      ? `Sem valores no mesmo período de ${year - 1}`
                      : `${p.delta.startsWith("-") ? "" : "+"}${p.delta.replace(".", ",")}% face ao mesmo período de ${year - 1}`}
                </dd>
              </div>
            ))}
          </dl>
          <MonthlyChart year={year} current={series.current} previous={series.previous} lastMonth={month} label={METRIC_LABEL[metric]} />
        </GlassCard>

        <div className="flex min-w-0 flex-col gap-5">
          <GlassCard aria-labelledby="shortcuts-title" className="flex flex-col gap-3">
            <SectionHeader titleId="shortcuts-title" tone="violet" icon={<Zap className="size-5" />} title="Atalhos" />
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
              {[
                { href: "/app/invoices/new?tipo=recibo", icon: Wallet, label: "Registar pagamento" },
                { href: "/app/customers", icon: UserPlus, label: "Novo cliente" },
                { href: "/app/products", icon: Package, label: "Novo produto ou serviço" },
                { href: "/app/invoices", icon: FolderOpen, label: "Ver documentos" },
              ].map((a) => (
                <li key={a.label}>
                  <Link href={a.href} className="focus-ring glass-subtle flex items-center gap-2.5 rounded-control px-3.5 py-2.5 text-xs font-semibold text-ink hover:bg-white/70">
                    <a.icon aria-hidden className="size-4 text-primary" />
                    {a.label}
                  </Link>
                </li>
              ))}
              <li className="sm:col-span-2 xl:col-span-1">
                <div aria-disabled className="glass-subtle flex items-start gap-2.5 rounded-control px-3.5 py-2.5 text-xs opacity-75">
                  <FileDown aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                  <span>
                    <span className="block font-semibold text-ink-muted">Exportar SAF-T (AO)</span>
                    <span className="text-ink-subtle">Fica disponível quando a estrutura oficial do ficheiro estiver confirmada.</span>
                  </span>
                </div>
              </li>
            </ul>
          </GlassCard>

          <GlassCard aria-labelledby="expiring-title" className="flex flex-col gap-3">
            <SectionHeader titleId="expiring-title" tone="indigo" icon={<Clock className="size-5" />} title="Validade a terminar" description="Pró-formas à espera, nos próximos 3 dias" />
            {data.expiring.length === 0 ? (
              <p className="text-xs text-ink-subtle">Nenhuma pró-forma perto do fim da validade.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-white/60">
                {data.expiring.map(({ doc, days }) => (
                  <li key={doc.id}>
                    <Link href={`/app/invoices/${doc.id}`} className="focus-ring flex items-center justify-between gap-3 rounded px-1 py-2.5 text-xs hover:bg-white/40">
                      <span className="flex min-w-0 flex-col">
                        <span className="tabular font-bold text-ink">{doc.number}</span>
                        <span className="truncate text-ink-subtle">{doc.draft.customer?.name}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end">
                        <span className="tabular font-bold text-ink">{formatMoney(doc.totals?.total ?? "0")}</span>
                        <span className={cn("font-semibold", days < 0 ? "text-danger-ink" : "text-warning-ink")}>
                          {days < 0 ? `Terminou a ${formatDateIso(doc.draft.dueDate)}` : days === 0 ? "Termina hoje" : `Faltam ${days} ${days === 1 ? "dia" : "dias"}`}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </GlassCard>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <GlassCard aria-labelledby="aging-title" className="flex flex-col gap-4">
          <SectionHeader titleId="aging-title" tone="cyan" icon={<Hourglass className="size-5" />} title="Em aberto por antiguidade" description="Quanto se deve, pelo tempo que passou do vencimento" />
          {data.openTotal.isZero() ? (
            <EmptyState title="Nada em aberto" description="Quando uma factura emitida ficar por pagar, aparece aqui pelo tempo que passou do vencimento." />
          ) : (
            <ul className="flex flex-col gap-3">
              {data.aging.map((b) => {
                const late = b.key !== "current";
                const amount = new Money(b.amount);
                return (
                  <li key={b.key} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className={cn("flex items-center gap-1.5 font-semibold", late && amount.gt(0) ? "text-danger-ink" : "text-ink")}>
                        {late && amount.gt(0) && <AlertTriangle aria-hidden className="size-3.5" />}
                        {b.label}
                      </span>
                      <span className="tabular shrink-0 text-ink">
                        <span className="font-bold">{formatMoney(b.amount)}</span>
                        <span className="text-ink-subtle">
                          {" "}· {b.count} {b.count === 1 ? "doc." : "docs."}
                        </span>
                      </span>
                    </div>
                    <div aria-hidden className="h-2.5 rounded-[4px] bg-slate-900/[0.06]">
                      <div className="h-full rounded-[4px]" style={{ width: agingMax.isZero() ? 0 : `${amount.dividedBy(agingMax).times(100).toFixed(1)}%`, background: BAR }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </GlassCard>

        <GlassCard aria-labelledby="debtors-title" className="flex flex-col gap-4">
          <SectionHeader titleId="debtors-title" tone="cyan" icon={<Users className="size-5" />} title="Quem mais deve" description="Os clientes com mais valor em aberto" />
          {data.debtors.length === 0 ? (
            <EmptyState title="Nenhum cliente em dívida" description="Os clientes com facturas por pagar aparecem aqui, do maior para o menor valor." />
          ) : (
            <ol className="flex flex-col gap-3.5">
              {data.debtors.map((d) => (
                <li key={d.key} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="min-w-0 truncate font-bold text-ink">{d.name}</span>
                    <span className="tabular shrink-0 font-bold text-ink">{formatMoney(d.open)}</span>
                  </div>
                  <div aria-hidden className="h-2.5 rounded-[4px] bg-slate-900/[0.06]">
                    <div className="h-full rounded-[4px]" style={{ width: `${d.share}%`, background: BAR }} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                    <span className="text-ink-subtle">
                      {d.share}% do total em aberto · {d.documents} {d.documents === 1 ? "documento" : "documentos"}
                      {new Money(d.overdue).gt(0) && (
                        <span className="ml-1.5 inline-flex items-center gap-1 font-semibold text-danger-ink">
                          <AlertTriangle aria-hidden className="size-3" />
                          {formatMoney(d.overdue)} vencido
                        </span>
                      )}
                    </span>
                    <Link href={`/app/invoices/new?tipo=recibo&documento=${d.firstDocumentId}`} className="focus-ring rounded font-bold text-primary hover:underline">
                      Receber<span className="sr-only"> de {d.name}</span>
                    </Link>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </GlassCard>
      </div>

      <GlassCard aria-labelledby="quarters-title" className="flex flex-col gap-4">
        <SectionHeader titleId="quarters-title" icon={<Sigma className="size-5" />} title={`Resumo de ${year} por trimestre`} description="Facturado líquido de notas de crédito; recebido pela data do recibo" />
        <div className="relative overflow-x-auto rounded-control border border-white/80 bg-white/35">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs">
            <caption className="sr-only">Resumo de {year} por trimestre</caption>
            <thead>
              <tr className="glass-subtle border-b border-white/60 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                <th scope="col" className="px-3 py-2.5">Trimestre</th>
                <th scope="col" className="px-3 py-2.5 text-right">Sem IVA</th>
                <th scope="col" className="px-3 py-2.5 text-right">IVA</th>
                <th scope="col" className="px-3 py-2.5 text-right">Facturado</th>
                <th scope="col" className="px-3 py-2.5 text-right">Recebido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/60">
              {data.quarters.map((q) => {
                const future = q.quarter > currentQuarter;
                const cell = (v: string) => (future ? "–" : formatMoney(v));
                return (
                  <tr key={q.quarter} className={cn(future && "text-ink-faint")}>
                    <th scope="row" className="whitespace-nowrap px-3 py-2.5 font-semibold text-ink">
                      {q.quarter}.º trimestre
                      <span className="block text-[11px] font-normal text-ink-subtle">
                        {MONTH_NAMES[q.quarter * 3 - 3]} a {MONTH_NAMES[q.quarter * 3 - 1]}
                        {q.quarter === currentQuarter && " · em curso"}
                      </span>
                    </th>
                    <td className="tabular px-3 py-2.5 text-right text-ink-muted">{cell(q.net)}</td>
                    <td className="tabular px-3 py-2.5 text-right text-ink-muted">{cell(q.tax)}</td>
                    <td className="tabular px-3 py-2.5 text-right font-bold text-ink">{cell(q.billed)}</td>
                    <td className="tabular px-3 py-2.5 text-right text-ink">{cell(q.received)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-white/80 bg-white/40">
                <th scope="row" className="px-3 py-2.5 font-bold text-ink">Total do ano</th>
                <td className="tabular px-3 py-2.5 text-right font-semibold text-ink">{formatMoney(quartersTotal.net)}</td>
                <td className="tabular px-3 py-2.5 text-right font-semibold text-ink">{formatMoney(quartersTotal.tax)}</td>
                <td className="tabular px-3 py-2.5 text-right font-bold text-ink">{formatMoney(quartersTotal.billed)}</td>
                <td className="tabular px-3 py-2.5 text-right font-semibold text-ink">{formatMoney(quartersTotal.received)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="flex items-start gap-1.5 text-[11px] text-ink-subtle">
          <CalendarClock aria-hidden className="mt-px size-3.5 shrink-0" />
          Serve para acompanhar o negócio. A declaração do IVA deve ser preparada com o seu contabilista.
        </p>
      </GlassCard>

      <GlassCard aria-labelledby="recent-title" className="flex flex-col gap-3">
        <SectionHeader titleId="recent-title" icon={<History className="size-5" />} title="Últimos documentos" description="Os que mudaram há menos tempo" />
        {data.recent.length === 0 ? (
          <EmptyState
            title="Ainda não há documentos"
            description="Comece por uma pró-forma: não tem valor fiscal e já pode ser emitida."
            action={
              <GlassLinkButton href="/app/invoices/new?tipo=proforma" variant="accent">
                <FileText aria-hidden className="size-4" />
                Nova pró-forma
              </GlassLinkButton>
            }
          />
        ) : (
          <ul className="flex flex-col divide-y divide-white/60">
            {data.recent.map((doc) => {
              const status = displayStatus(doc, today);
              return (
                <li key={doc.id}>
                  <Link href={`/app/invoices/${doc.id}`} className="focus-ring flex flex-wrap items-center justify-between gap-3 rounded px-1 py-2.5 text-xs hover:bg-white/40">
                    <span className="flex min-w-0 flex-col">
                      <span className="tabular font-bold text-ink">{doc.number ?? `${getDocumentType(doc.type).shortLabel} (rascunho)`}</span>
                      <span className="truncate text-ink-subtle">
                        {getDocumentType(doc.type).shortLabel} · {doc.draft.customer?.name ?? "Sem cliente"} · {formatDateIso(doc.draft.issueDate)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular font-bold text-ink">{formatMoney(documentTotals(doc, today).total)}</span>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>
    </div>
  );
}
