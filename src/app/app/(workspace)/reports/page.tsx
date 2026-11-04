import type { Metadata } from "next";
import { ReportsView, REPORT_VIEWS, type ReportViewKey } from "@/components/reports/reports-view";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { EmptyState } from "@/components/ui/states";
import { tenantDb } from "@/lib/server/tenant-db";
import { can } from "@/modules/authorization/domain/permissions";
import { aging } from "@/modules/documents/domain/insights";
import { customerSummary, documentRows, groupTotals, parseRange, periodSummary, rangePresets, taxSummary } from "@/modules/documents/domain/reports";
import { loadReportDocuments } from "@/modules/documents/report-data";
import { requireTenantContext } from "@/modules/identity/session";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Relatórios" };

type Search = { de?: string | string[]; ate?: string | string[]; vista?: string | string[] };
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const context = await requireTenantContext();
  if (!can(context.role, "report", "view")) {
    return (
      <>
        <PageHeader title="Relatórios" />
        <GlassCard>
          <EmptyState
            title="Sem acesso aos relatórios"
            description="O seu papel nesta empresa não inclui os relatórios. Peça ao proprietário ou a um administrador, se precisar deles."
          />
        </GlassCard>
      </>
    );
  }

  const search = await searchParams;
  const today = todayInLuanda();
  const parsed = parseRange(one(search.de), one(search.ate), today);
  const range = parsed.range;
  const requested = one(search.vista);
  const view: ReportViewKey = REPORT_VIEWS.some((v) => v.key === requested) ? (requested as ReportViewKey) : "summary";

  // Só os documentos da empresa activa (cliente preso à empresa); os totais são os congelados na emissão.
  const docs = await loadReportDocuments(tenantDb(context.tenantId));
  const rows = documentRows(docs, range);

  return (
    <ReportsView
      today={today}
      range={range}
      rangeError={parsed.ok ? null : parsed.error}
      view={view}
      presets={rangePresets(today)}
      canExport={can(context.role, "report", "export")}
      summary={periodSummary(docs, range)}
      rows={rows}
      groups={groupTotals(rows)}
      taxes={taxSummary(docs, range)}
      customers={customerSummary(docs, range)}
      aging={aging(docs, today)}
    />
  );
}
