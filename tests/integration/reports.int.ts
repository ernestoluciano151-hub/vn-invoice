// Relatórios sobre a base de testes: só os documentos numerados da empresa activa, sem rascunhos, e a soma
// dos retratos bate com o painel. Os documentos fiscais são inseridos à mão (a emissão fiscal real está
// bloqueada até à validação da AGT); servem só para o teste. npm run db:test:prepare && npm run test:integration
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { EMPTY_CUSTOMER, type Customer } from "../../src/modules/customers/types.ts";
import { billed, received } from "../../src/modules/documents/domain/insights.ts";
import { newDocument, seriesFor } from "../../src/modules/documents/domain/lifecycle.ts";
import { newReceipt } from "../../src/modules/documents/domain/receipts.ts";
import { documentRows, groupTotals, taxSummary } from "../../src/modules/documents/domain/reports.ts";
import { buildDocumentsExport } from "../../src/modules/documents/domain/export-json.ts";
import { loadDocumentExport, loadPeriodExport } from "../../src/modules/documents/export-data.ts";
import { loadReportDocuments } from "../../src/modules/documents/report-data.ts";
import { documentColumns } from "../../src/modules/documents/repository.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { createInitialDraft, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { Money } from "../../src/modules/invoicing/domain/money.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";

const url = process.env.TEST_DATABASE_URL;
const NOW = "2026-10-20T10:00:00.000Z";
const RANGE = { from: "2026-10-01", to: "2026-10-31" };
const RATES = documentTaxRates("2026-10-20", "2026-10-20");
const client: Customer = { ...EMPTY_CUSTOMER, id: "c1", name: "Cliente de Teste, Lda", taxId: "5000000001" };

function doc(type: DocumentTypeCode, price: string, issueDate: string, sequence: number, taxed = true): StoredDocument {
  const base = createInitialDraft(issueDate, "auto", "tmp", { documentType: type, paymentTermId: "net30" });
  const draft: InvoiceDraft = {
    ...base,
    customer: client,
    lines: [
      {
        key: "L1",
        catalogItemId: null,
        code: "",
        description: "Serviço de teste",
        unit: "un",
        quantity: "1",
        unitPrice: price,
        discountPercent: "0",
        taxRateId: taxed ? "IVA-RATE-01" : "IVA-ISENTO",
        exemptionCode: taxed ? null : "M02",
      },
    ],
  };
  const series = seriesFor(type, issueDate);
  return {
    ...newDocument(`rel-${randomUUID()}`, draft, NOW),
    status: "issued",
    series,
    sequence,
    number: `${series}/${sequence}`,
    totals: calculateDocument(draft.lines.map(toLineInput), RATES),
    issuedAt: NOW,
  };
}

describe("relatórios na base de dados", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const A = `relatorios-a-${randomUUID()}`;
  const B = `relatorios-b-${randomUUID()}`;
  const docsA: StoredDocument[] = [];

  before(async () => {
    base = createPrismaClient(url!);
    for (const id of [A, B]) await base.organization.create({ data: { id, name: id, slug: id, createdAt: new Date() } });

    const ft = doc("invoice", "100000", "2026-10-05", 1);
    const nc = doc("credit_note", "10000", "2026-10-10", 1);
    const fr = doc("invoice_receipt", "30000", "2026-10-12", 1, false);
    const pp = doc("proforma", "500000", "2026-10-06", 1);
    const cancelled = { ...doc("proforma", "7000", "2026-10-07", 2), status: "cancelled" as const };
    const r = newReceipt(`rel-${randomUUID()}`, { customer: client, issueDate: "2026-10-15", payment: { mechanism: "TB", allocations: [{ documentId: ft.id, number: ft.number!, amount: "40000" }] }, notes: "" }, NOW);
    const rc: StoredDocument = { ...r, status: "issued", series: "RG 2026", sequence: 1, number: "RG 2026/1", issuedAt: NOW };
    const draft: StoredDocument = { ...doc("invoice", "888", "2026-10-09", 99), status: "draft", series: null, sequence: null, number: null, totals: null };
    docsA.push(ft, nc, fr, pp, cancelled, rc);

    const a = scopedToTenant(base, A);
    for (const d of [...docsA, draft]) await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });
    // Outra empresa com um valor que daria nas vistas se o isolamento falhasse.
    const intruder = doc("invoice", "9999999", "2026-10-05", 1);
    await scopedToTenant(base, B).document.create({ data: { tenantId: B, id: intruder.id, ...documentColumns(intruder) } });
  });

  after(async () => {
    // A base de testes é descartável: documentos numerados não se apagam, de propósito.
    await base?.$disconnect();
  });

  test("só os documentos numerados da empresa activa, sem rascunhos nem documentos de outra empresa", async () => {
    const loaded = await loadReportDocuments(scopedToTenant(base, A));
    assert.deepEqual(new Set(loaded.map((d) => d.id)), new Set(docsA.map((d) => d.id)));
    assert.ok(loaded.every((d) => d.status !== "draft"));
    const fromB = await loadReportDocuments(scopedToTenant(base, B));
    assert.equal(fromB.length, 1);
    assert.ok(!fromB.some((d) => docsA.some((a) => a.id === d.id)));
  });

  test("lido da base, Σ retratos fiscais = facturado, Σ IVA por taxa = IVA facturado, e recebido bate", async () => {
    const loaded = await loadReportDocuments(scopedToTenant(base, A));
    const rows = documentRows(loaded, RANGE);
    const fiscal = groupTotals(rows).find((g) => g.group === "fiscal")!;
    const b = billed(loaded, RANGE);
    assert.equal(fiscal.total, b.total.toFixed(2));
    assert.equal(fiscal.count, 3);
    assert.equal(taxSummary(loaded, RANGE).reduce((s, t) => s.plus(t.tax), new Money(0)).toFixed(2), b.tax.toFixed(2));
    // 100000 + IVA − (10000 + IVA) + 30000 isento.
    assert.ok(b.total.gt(120000));
    const receipt = groupTotals(rows).find((g) => g.group === "receipt")!;
    assert.equal(new Money(receipt.total).plus(30000).toFixed(2), received(loaded, RANGE).toFixed(2));
    assert.equal(rows.filter((r) => r.cancelled).length, 1);
  });

  test("JSON do período: os mesmos documentos do CSV, só da empresa activa, com os totais gravados", async () => {
    const a = scopedToTenant(base, A);
    const loaded = await loadPeriodExport(a, RANGE);
    assert.ok(loaded.ok);
    const file = buildDocumentsExport(loaded.documents, { company: { name: "A", taxId: "" }, period: RANGE, exportedAt: NOW });
    assert.deepEqual(file.documents.map((d) => d.number), documentRows(await loadReportDocuments(a), RANGE).map((r) => r.number));
    assert.equal(file.documentCount, docsA.length);
    for (const d of docsA.filter((x) => x.type !== "receipt")) {
      assert.equal(file.documents.find((x) => x.number === d.number)?.totals?.total, d.totals!.total);
    }
    assert.ok(!JSON.stringify(file).includes("9999999"), "valor da outra empresa");
  });

  test("JSON do período: os limites das datas contam na base e o excesso recusa em vez de cortar", async () => {
    const a = scopedToTenant(base, A);
    const day = await loadPeriodExport(a, { from: "2026-10-05", to: "2026-10-06" });
    assert.ok(day.ok);
    assert.deepEqual(new Set(day.documents.map((d) => d.number)), new Set(["FT 2026/1", "PP 2026/1"]));
    const none = await loadPeriodExport(a, { from: "2026-09-01", to: "2026-10-04" });
    assert.ok(none.ok);
    assert.equal(none.documents.length, 0);
    assert.deepEqual(await loadPeriodExport(a, RANGE, docsA.length - 1), { ok: false, count: docsA.length });
  });

  test("JSON de um documento: o rascunho e o documento de outra empresa não existem", async () => {
    const mine = docsA[0];
    assert.equal((await loadDocumentExport(scopedToTenant(base, A), mine.id))?.number, mine.number);
    assert.equal(await loadDocumentExport(scopedToTenant(base, B), mine.id), null);
    const draft = await scopedToTenant(base, A).document.findFirstOrThrow({ where: { status: "draft" } });
    assert.equal(await loadDocumentExport(scopedToTenant(base, A), draft.id), null);
  });

  test("JSON do período: lê mais do que uma parte sem repetir nem saltar documentos", async () => {
    const C = `relatorios-c-${randomUUID()}`;
    await base.organization.create({ data: { id: C, name: C, slug: C, createdAt: new Date() } });
    const many = Array.from({ length: 405 }, (_, i) => doc("proforma", "1000", "2026-10-05", i + 1));
    const c = scopedToTenant(base, C);
    await c.document.createMany({ data: many.map((d) => ({ tenantId: C, id: d.id, ...documentColumns(d) })) });
    const loaded = await loadPeriodExport(c, RANGE);
    assert.ok(loaded.ok);
    assert.equal(loaded.documents.length, 405);
    assert.equal(new Set(loaded.documents.map((d) => d.number)).size, 405);
  });
});
