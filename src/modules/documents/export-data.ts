/**
 * Leitura dos documentos para a exportação em JSON (infraestrutura). Recebe sempre o cliente preso à empresa
 * activa (tenantDb / tenantAction), nunca o cliente global: um documento de outra empresa não existe aqui.
 */
import { buildFiscalInfo } from "../agt/submission/fiscal-info.ts";
import { isCompanySettings } from "../company/domain/company-form.ts";
import type { scopedToTenant } from "../tenancy/tenant-client.ts";
import { exportDocument, type ExportedDocument } from "./domain/export-json.ts";
import type { Range } from "./domain/insights.ts";
import { isStoredDocument } from "./stored.ts";

type TenantClient = ReturnType<typeof scopedToTenant>;

/**
 * Acima disto pede-se um período mais curto; o ficheiro nunca sai cortado. Medido a 29/12/2026 com 10 000 documentos
 * de 5 linhas: 41 MB, 4 s a ler e 1 s a montar, com o servidor ocupado nesse segundo. Metade disso é aceitável.
 */
export const MAX_EXPORT_DOCUMENTS = 5_000;
/**
 * Lê-se por partes: cada registo guardado traz o logótipo da empresa, que não vai no ficheiro. Assim só fica em
 * memória o que se exporta, e não milhares de cópias da mesma imagem.
 */
const BATCH = 200;

const SELECT = {
  id: true,
  data: true,
  agtState: true,
  agtDocumentNo: true,
  agtSeries: { select: { environment: true } },
  pdf: { select: { sha256: true } },
  agtSubmissions: {
    select: { documentStatus: true, errors: true, submission: { select: { createdAt: true, status: true, requestId: true } } },
  },
  agtChecks: { select: { createdAt: true, decision: true, validationStatus: true } },
} as const;

const NUMBERED = { status: { in: ["issued", "cancelled"] } };

type Row = Awaited<ReturnType<typeof readBatch>>[number];

function readBatch(db: TenantClient, where: object, afterId: string | null) {
  return db.document.findMany({
    where: { AND: [NUMBERED, where, ...(afterId === null ? [] : [{ id: { gt: afterId } }])] },
    select: SELECT,
    orderBy: { id: "asc" },
    take: BATCH,
  });
}

function toExported(row: Row): ExportedDocument {
  const exported = isStoredDocument(row.data)
    ? exportDocument({
        document: row.data,
        pdfSha256: row.pdf?.sha256 ?? null,
        agt: buildFiscalInfo({
          document: { agtState: row.agtState, agtDocumentNo: row.agtDocumentNo, environment: row.agtSeries?.environment ?? null },
          submissions: row.agtSubmissions.map((s) => ({ ...s.submission, documentStatus: s.documentStatus, errors: s.errors, events: [] })),
          checks: row.agtChecks,
        }),
      })
    : null;
  // Um documento numerado que não se consegue ler não pode faltar em silêncio no ficheiro.
  if (!exported) throw new Error(`exportação: o documento ${row.id} não tem o formato esperado`);
  return exported;
}

export type PeriodExport = { ok: true; documents: ExportedDocument[] } | { ok: false; count: number };

/** Documentos emitidos e anulados com data no período. Acima do limite não lê nada e devolve quantos são. */
export async function loadPeriodExport(db: TenantClient, range: Range, max = MAX_EXPORT_DOCUMENTS): Promise<PeriodExport> {
  const inPeriod = {
    AND: [
      { data: { path: ["draft", "issueDate"], gte: range.from } },
      { data: { path: ["draft", "issueDate"], lte: range.to } },
    ],
  };
  const count = await db.document.count({ where: { AND: [NUMBERED, inPeriod] } });
  if (count > max) return { ok: false, count };
  const documents: ExportedDocument[] = [];
  let afterId: string | null = null;
  for (;;) {
    const rows: Row[] = await readBatch(db, inPeriod, afterId);
    for (const row of rows) documents.push(toExported(row));
    if (rows.length < BATCH) return { ok: true, documents };
    afterId = rows[rows.length - 1].id;
  }
}

/** Um documento numerado da empresa. Nulo se não existir, for de outra empresa ou ainda for rascunho. */
export async function loadDocumentExport(db: TenantClient, id: string): Promise<ExportedDocument | null> {
  const [row] = await readBatch(db, { id }, null);
  return row ? toExported(row) : null;
}

/** Nome e NIF actuais da empresa, para o cabeçalho do ficheiro. Cada documento leva os seus, congelados na emissão. */
export async function exportCompany(db: TenantClient): Promise<{ name: string; taxId: string }> {
  const profile = await db.companyProfile.findFirst({ select: { data: true } });
  const company = profile && isCompanySettings(profile.data) ? profile.data : null;
  return { name: company?.name ?? "", taxId: company?.taxId ?? "" };
}
