// Arquivo dos PDFs originais (pedido de 03/11/2026) na base de testes: guardado na emissão, com SHA-256,
// sem substituição, alteração nem remoção, e isolado por empresa.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { CompanySettings } from "../../src/modules/company/types.ts";
import { cancelDocument, issueDocument, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { documentColumns, writeDocument } from "../../src/modules/documents/repository.ts";
import { PdfIntegrityError, archiveOriginalPdf, paidDocuments, readArchivedPdf } from "../../src/modules/documents/pdf/archive.ts";
import { receiptPdfData } from "../../src/modules/documents/pdf/receipt-data.ts";
import { newReceipt, receiptTotals } from "../../src/modules/documents/domain/receipts.ts";
import { EMPTY_CUSTOMER } from "../../src/modules/customers/types.ts";
import { createInitialDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { sha256Hex } from "../../src/modules/documents/pdf/render.ts";
import { PDF_TEMPLATE_VERSION, RECEIPT_TEMPLATE_VERSION } from "../../src/modules/documents/pdf/template.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { createEmailOutbox } from "../../src/modules/communications/email/outbox.ts";
import { renderTransactionalEmail } from "../../src/modules/communications/email/transactional.ts";
import type { EmailMessage } from "../../src/modules/communications/email/sender.ts";
import type { InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { openEntitlements } from "../support/entitlements.ts";

/** Os totais que o editor mostra e envia (a mesma fachada do Fiscal Engine, com as taxas activas). */
const editorTotals = (d: StoredDocument) => calculateDocument(d.draft.lines.map(toLineInput), documentTaxRates(d.draft.issueDate, d.draft.issueDate));

const url = process.env.TEST_DATABASE_URL;
const TODAY = "2026-11-03";
const NOW = "2026-11-03T10:00:00.000Z";

const company = (taxId: string): CompanySettings => ({
  ...EMPTY_COMPANY,
  name: "Empresa PDF",
  taxId,
  vatRegime: "general",
  address: "Rua de Teste, 1",
  province: "Luanda",
  municipality: "Luanda",
  phone: "+244 900 000 000",
});
const draft = { documentType: "proforma", issueDate: TODAY, dueDate: TODAY, customer: null, lines: [], notes: "" } as unknown as InvoiceDraft;
const writer = (tenantId: string) => ({ tenantId, userId: "user-ana", userName: "Ana Teste", can: () => true, entitlements: openEntitlements() });

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

describe("arquivo dos PDFs originais", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const A = `pdf-a-${randomUUID()}`;
  const B = `pdf-b-${randomUUID()}`;
  const nif = `6${randomInt(100_000_000, 1_000_000_000)}`;
  let issued: StoredDocument;

  before(async () => {
    base = createPrismaClient(url!);
    for (const id of [A, B]) await base.organization.create({ data: { id, name: id, slug: id, createdAt: new Date() } });
    await scopedToTenant(base, A).companyProfile.create({ data: { tenantId: A, name: "A", taxId: nif, data: company(nif) as never } });

    const a = scopedToTenant(base, A);
    const d = newDocument(`doc-${randomUUID()}`, draft, NOW);
    await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });
    const r = issueDocument(d, { all: [], today: TODAY, now: NOW, companyErrors: [], company: companySnapshot(company(nif)), totals: editorTotals(d) });
    assert.ok(r.ok);
    issued = await a.$transaction((tx) => writeDocument(tx, writer(A), r.value, TODAY));
  });

  after(async () => {
    await base?.$disconnect();
  });

  test("a emissão guarda um original com SHA-256, tamanho, tipo, versão, data de emissão e autor", async () => {
    const rows = await scopedToTenant(base, A).documentPdf.findMany({ where: { documentId: issued.id } });
    assert.equal(rows.length, 1);
    const row = rows[0];
    const content = Buffer.from(row.content);
    assert.equal(content.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.equal(row.sha256, sha256Hex(content));
    assert.equal(row.sizeBytes, content.length);
    assert.equal(row.mimeType, "application/pdf");
    assert.equal(row.templateVersion, PDF_TEMPLATE_VERSION);
    assert.equal(row.issuedAt.toISOString(), issued.issuedAt);
    assert.equal(row.createdBy, "user-ana");
    const read = await readArchivedPdf(scopedToTenant(base, A), issued.id);
    assert.equal(read?.sha256, row.sha256);
  });

  test("o original não se substitui, não se altera e não se apaga, nem por TRUNCATE", async () => {
    const a = scopedToTenant(base, A);
    const row = await a.documentPdf.findFirstOrThrow({ where: { documentId: issued.id } });
    const other = Buffer.concat([Buffer.from(row.content), Buffer.from("\n% alterado")]);
    await rejectsWith(a.documentPdf.updateMany({ where: { id: row.id }, data: { content: new Uint8Array(other) } }), "42501");
    await rejectsWith(a.documentPdf.updateMany({ where: { id: row.id }, data: { templateVersion: "a4-v2" } }), "42501");
    await rejectsWith(a.documentPdf.deleteMany({ where: { id: row.id } }), "42501");
    // Sem CASCADE, a referência da fila de emails já o impede; com CASCADE, o trigger recusa.
    await assert.rejects(base.$executeRawUnsafe(`TRUNCATE "document_pdf"`));
    await rejectsWith(base.$executeRawUnsafe(`TRUNCATE "document_pdf" CASCADE`), "42501");
    // Um segundo «original» para o mesmo documento é recusado.
    await rejectsWith(
      a.documentPdf.create({
        data: { tenantId: A, documentId: issued.id, content: new Uint8Array(other), sha256: sha256Hex(other), sizeBytes: other.length, templateVersion: "a4-v1", issuedAt: new Date(NOW) },
      }),
      "23505",
    );
    const after = await a.documentPdf.findFirstOrThrow({ where: { documentId: issued.id } });
    assert.equal(after.sha256, row.sha256);
  });

  test("a base recusa conteúdo que não bate com o SHA-256, que não é PDF, ou de um rascunho", async () => {
    const a = scopedToTenant(base, A);
    const d = newDocument(`doc-${randomUUID()}`, draft, NOW);
    await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });
    const pdf = Buffer.from("%PDF-1.4\n% teste\n");
    const fields = { tenantId: A, documentId: d.id, sizeBytes: pdf.length, templateVersion: "a4-v1", issuedAt: new Date(NOW) };
    await rejectsWith(a.documentPdf.create({ data: { ...fields, content: new Uint8Array(pdf), sha256: "0".repeat(64) } }), "23514");
    const html = Buffer.from("<html>PDF falso</html>");
    await rejectsWith(a.documentPdf.create({ data: { ...fields, content: new Uint8Array(html), sha256: sha256Hex(html), sizeBytes: html.length } }), "23514");
    // Conteúdo certo, mas o documento ainda é rascunho.
    await rejectsWith(a.documentPdf.create({ data: { ...fields, content: new Uint8Array(pdf), sha256: sha256Hex(pdf) } }), "23514");
  });

  test("anular depois de emitir não toca no original", async () => {
    const a = scopedToTenant(base, A);
    const row = await a.documentPdf.findFirstOrThrow({ where: { documentId: issued.id } });
    const c = cancelDocument(issued, "Proposta recusada pelo cliente", NOW);
    assert.ok(c.ok);
    await a.$transaction((tx) => writeDocument(tx, writer(A), c.value, TODAY));
    const same = await a.documentPdf.findMany({ where: { documentId: issued.id } });
    assert.equal(same.length, 1);
    assert.equal(same[0].sha256, row.sha256);
  });

  test("outra empresa não lê o PDF de A", async () => {
    const b = scopedToTenant(base, B);
    assert.equal(await b.documentPdf.findFirst({ where: { documentId: issued.id } }), null);
    assert.equal(await readArchivedPdf(b, issued.id), null);
    await assert.rejects(b.documentPdf.findMany({ where: { tenantId: A } }), /tenantId diferente/);
  });

  test("o envio por email anexa o original lido do arquivo; a fila guarda só a referência", async () => {
    const row = await scopedToTenant(base, A).documentPdf.findFirstOrThrow({ where: { documentId: issued.id } });
    const sent: EmailMessage[] = [];
    const outbox = createEmailOutbox(base, { send: async (m) => (sent.push(m), { id: "fake" }) });
    const content = renderTransactionalEmail({ kind: "invoice", issuer: { name: "Empresa PDF", taxId: "5000000001", bankAccounts: [] }, document: { label: "Factura pró-forma", number: issued.number!, issueDate: "03/11/2026", total: "0,00 Kz" }, message: "Bom dia" });
    const id = await outbox.enqueue("document", { to: `delivered+pdf-${randomUUID()}@resend.dev`, ...content }, { tenantId: A, pdfId: row.id, filename: "Factura pro-forma.pdf", replyTo: "geral@exemplo.ao" });
    assert.equal(sent.length, 1);
    const attachment = sent[0].attachments?.[0];
    assert.ok(attachment);
    assert.equal(sha256Hex(attachment.content), row.sha256);
    assert.equal(attachment.contentType, "application/pdf");
    assert.equal(sent[0].replyTo, "geral@exemplo.ao");
    const queued = await base.emailOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(queued.status, "sent");
    assert.equal(queued.attachmentPdfId, row.id);
    assert.equal(queued.html, null);
    // Sem empresa, a referência ao anexo é recusada pela base.
    await assert.rejects(base.emailOutbox.create({ data: { kind: "document", toAddress: "x@resend.dev", expiresAt: new Date(), attachmentPdfId: row.id } }));
  });

  test("na leitura, bytes que não batem com o SHA-256 registado são recusados", async () => {
    const row = await scopedToTenant(base, A).documentPdf.findFirstOrThrow({ where: { documentId: issued.id } });
    const tampered = Buffer.from(row.content);
    tampered[tampered.length - 2] ^= 0xff;
    const fake = { documentPdf: { findFirst: async () => ({ ...row, content: tampered }) } };
    await assert.rejects(readArchivedPdf(fake as never, issued.id), PdfIntegrityError);
  });

  test("recibo: original próprio, com os valores congelados de cada documento pago", async () => {
    // A emissão fiscal real está bloqueada até à validação da AGT: a factura e o recibo emitidos são
    // inseridos à mão, só para o teste.
    const a = scopedToTenant(base, A);
    const customer = { ...EMPTY_CUSTOMER, id: "c1", name: "Cliente PDF, Lda", taxId: "5000000001" };
    const invoiceDraft: InvoiceDraft = {
      ...createInitialDraft(TODAY, "auto", "tmp", { documentType: "invoice", paymentTermId: "net30" }),
      customer,
      lines: [{ key: "L1", catalogItemId: null, code: "", description: "Serviço", unit: "un", quantity: "1", unitPrice: "100000", discountPercent: "0", taxRateId: "IVA-RATE-01", exemptionCode: null }],
    };
    const base0 = newDocument(`doc-${randomUUID()}`, invoiceDraft, NOW);
    const invoice: StoredDocument = {
      ...base0,
      status: "issued",
      series: "FT 2026",
      sequence: 1,
      number: "FT 2026/1",
      totals: editorTotals(base0),
      company: companySnapshot(company(nif)),
      issuedAt: NOW,
    };
    await a.document.create({ data: { tenantId: A, id: invoice.id, ...documentColumns(invoice) } });

    const payment = { mechanism: "TB" as const, allocations: [{ documentId: invoice.id, number: invoice.number!, amount: "60000" }] };
    const r = newReceipt(`doc-${randomUUID()}`, { customer, issueDate: TODAY, payment, notes: "Primeira prestação" }, NOW);
    const receipt: StoredDocument = {
      ...r,
      status: "issued",
      series: "RG 2026",
      sequence: 1,
      number: "RG 2026/1",
      totals: receiptTotals(payment),
      company: companySnapshot(company(nif)),
      issuedAt: NOW,
    };
    await a.document.create({ data: { tenantId: A, id: receipt.id, ...documentColumns(receipt) } });

    const archived = await a.$transaction((tx) => archiveOriginalPdf(tx, A, receipt, "user-ana"));
    assert.equal(archived.templateVersion, RECEIPT_TEMPLATE_VERSION);
    assert.equal(archived.content.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.equal(archived.sha256, sha256Hex(archived.content));
    const read = await readArchivedPdf(a, receipt.id);
    assert.equal(read?.sha256, archived.sha256);

    // O que vai no PDF: a factura com o total e o IVA que ficaram nela, e o valor imputado.
    const data = receiptPdfData(receipt, await paidDocuments(a, receipt), receipt.company!, "issued");
    assert.deepEqual(data.rows, [{ number: "FT 2026/1", issueDate: TODAY, total: invoice.totals!.total, taxTotal: invoice.totals!.taxTotal, amount: "60000" }]);
    assert.equal(data.total, "60000.00");
    assert.equal(invoice.totals!.total, "114000.00");
    // Outra empresa não vê a factura paga nem o original do recibo.
    assert.deepEqual(await paidDocuments(scopedToTenant(base, B), receipt), []);
    assert.equal(await readArchivedPdf(scopedToTenant(base, B), receipt.id), null);
  });
});
