// Correcção de um documento rejeitado pela AGT na base de testes (F7, migração 20261208100000): a correcção emitida
// com outro número da série, o que sai para a AGT (documentStatus C e rejectedDocumentNo), as regras da base
// (só um rejeitado do mesmo tipo, uma correcção por rejeitado, mesma empresa, mesmo ambiente e NIF, nada muda depois
// de numerada), D1 (só quem pode criar notas de crédito) e D3 (nada de notas sobre um rejeitado).
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
//
// As séries são FIXTURES DE TESTE («TEST…», respostas escritas à mão com `fixture: "TEST"`); nenhuma veio da AGT
// e nenhum pedido sai para a rede. O estado «rejected» chega pelas mesmas transições que a tarefa de submissão usa.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { NOT_ALLOWED } from "../../src/modules/authorization/domain/permissions.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { CompanySettings } from "../../src/modules/company/types.ts";
import type { Customer } from "../../src/modules/customers/types.ts";
import { AGT_ORIGIN_REJECTED, createCorrection, issueDocument, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { createAdjustment } from "../../src/modules/documents/domain/adjustments.ts";
import { companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { documentColumns, writeDocument, writeDocuments, type DocumentWriter } from "../../src/modules/documents/repository.ts";
import { isStoredDocument, type StoredDocument } from "../../src/modules/documents/stored.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { newLine, type DraftLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { parseSeriesFEResult } from "../../src/modules/agt/series/series-result.ts";
import { agtDocumentColumns } from "../../src/modules/agt/series/allocator.ts";
import { allocateAgtNumber, recordSeriesRequest, storeAuthorisedSeries } from "../../src/modules/agt/series/series-repository.ts";
import { createStoredDocumentSource } from "../../src/modules/agt/submission/stored-document-source.ts";
import { readFiscalInfo } from "../../src/modules/agt/submission/fiscal-info-repository.ts";
import { openEntitlements } from "../support/entitlements.ts";

const url = process.env.TEST_DATABASE_URL;
const TODAY = "2026-12-08";

const company = (taxId: string): CompanySettings => ({
  ...EMPTY_COMPANY,
  name: "Empresa de Teste",
  taxId,
  vatRegime: "general",
  address: "Rua de Teste, 1",
  province: "Luanda",
  municipality: "Luanda",
  phone: "+244 900 000 000",
});
const customer = { id: "c-teste", name: "Cliente de Teste", taxId: "5000000000", email: "", phone: "", address: "", municipality: "Luanda", province: "Luanda", country: "Angola" } as Customer;
const item = { id: "i-teste", code: "TESTE-1", type: "service" as const, name: "Serviço de teste", unit: "serviço", unitPrice: "1000", taxRuleId: "IVA-RATE-01" };
const catalogLine = (): DraftLine => ({ ...newLine("l1", item), quantity: "2" });

describe("correcção de um documento rejeitado pela AGT", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  let networkCalls = 0;
  const realFetch = globalThis.fetch;

  type Company = { tenantId: string; nif: string; writer: DocumentWriter };

  async function newCompany(): Promise<Company> {
    const tenantId = `agt-cor-${randomUUID()}`;
    const nif = `5${randomInt(100_000_000, 1_000_000_000)}`;
    await base.organization.create({ data: { id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() } });
    await scopedToTenant(base, tenantId).companyProfile.create({ data: { tenantId, name: "Teste", taxId: nif, data: company(nif) as never } });
    const writer: DocumentWriter = { tenantId, userId: "user-teste", userName: "Pessoa de Teste", can: () => true, entitlements: openEntitlements(), agtIssue: "homologation" };
    return { tenantId, nif, writer };
  }

  async function newSeries(c: Company, documentType: string, environment: "homologation" | "production" = "homologation") {
    const seriesCode = `TEST${documentType}${randomInt(100_000, 999_999)}`;
    const requestBody = { fixture: "TEST", taxRegistrationNumber: c.nif, seriesYear: 2026, documentType, establishmentNumber: "SEDE", seriesContingencyIndicator: "N" };
    const responseBody = { fixture: "TEST", seriesFEResult: { seriesCode, authorizedQuantity: 50, firstDocumentNo: 1, lastDocumentNo: 50 } };
    const id = await scopedToTenant(base, c.tenantId).$transaction(async (tx) => {
      const request = await recordSeriesRequest(tx, c.tenantId, {
        service: "solicitarSerie",
        environment,
        submissionUuid: randomUUID(),
        requestedBy: "user-teste",
        requestBody,
        outcome: "ok",
        httpStatus: 200,
        responseBody,
      });
      const row = await storeAuthorisedSeries(tx, c.tenantId, {
        requestId: request.id,
        environment,
        taxRegistrationNumber: c.nif,
        seriesYear: 2026,
        documentType,
        establishmentNumber: "SEDE",
        contingency: false,
        result: parseSeriesFEResult(responseBody),
      });
      return row.id;
    });
    return { id, seriesCode };
  }

  const db = (c: Company) => scopedToTenant(base, c.tenantId);
  const write = (c: Company, doc: StoredDocument, writer: DocumentWriter = c.writer) => db(c).$transaction((tx) => writeDocument(tx, writer, doc, TODAY));
  const writeAll = (c: Company, docs: StoredDocument[], writer: DocumentWriter = c.writer) => db(c).$transaction((tx) => writeDocuments(tx, writer, docs, TODAY));
  const stored = async (c: Company, id: string) => {
    const r = await db(c).document.findFirstOrThrow({ where: { id } });
    assert.ok(isStoredDocument(r.data));
    return { row: r, doc: r.data };
  };

  /** Emite como o editor: rascunho gravado e depois a emissão (o servidor dá o número da série da AGT). */
  async function issueDraft(c: Company, draftDoc: StoredDocument, writer: DocumentWriter = c.writer): Promise<StoredDocument> {
    await write(c, draftDoc, writer);
    const now = new Date().toISOString();
    const totals = calculateDocument(draftDoc.draft.lines.map(toLineInput), documentTaxRates(TODAY, TODAY));
    const r = issueDocument(draftDoc, { all: [], today: TODAY, now, companyErrors: [], company: companySnapshot(company(c.nif)), totals, fiscalIssue: true });
    assert.ok(r.ok, r.ok ? "" : r.reasons.join());
    return write(c, r.value, writer);
  }

  function invoiceDraft(patch: Partial<InvoiceDraft> = {}): StoredDocument {
    const draft = { documentType: "invoice", seriesId: "s", customer, issueDate: TODAY, dueDate: TODAY, paymentTermId: "net30", paymentMethodId: "bank_transfer", currency: "AOA", notes: "", lines: [catalogLine()], ...patch } as InvoiceDraft;
    return newDocument(`doc-${randomUUID()}`, draft, new Date().toISOString());
  }

  /** Factura emitida e rejeitada pela AGT, pelas transições da tarefa (à espera → submetido → rejeitado). */
  async function rejectedInvoice(c: Company) {
    const doc = await issueDraft(c, invoiceDraft());
    await db(c).document.updateMany({ where: { id: doc.id }, data: { agtState: "submitted" } });
    await db(c).document.updateMany({ where: { id: doc.id }, data: { agtState: "rejected" } });
    const { doc: data, row } = await stored(c, doc.id);
    return { doc: data, agtNo: row.agtDocumentNo! };
  }

  async function rejectsWith(promise: Promise<unknown>, codes: string[]) {
    await assert.rejects(promise, (error) => {
      assert.ok(codes.includes(databaseErrorCode(error) ?? ""), `esperado ${codes.join("/")}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
      return true;
    });
  }

  before(() => {
    // O PDF carrega o seu WASM por um URL `data:` (fica na máquina); tudo o resto conta como rede e falha.
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const target = input instanceof Request ? input.url : String(input);
      if (target.startsWith("data:")) return realFetch(input, init);
      networkCalls += 1;
      throw new Error("rede proibida nos testes");
    }) as typeof fetch;
    base = createPrismaClient(url!);
  });

  after(async () => {
    globalThis.fetch = realFetch;
    assert.equal(networkCalls, 0, "nenhum pedido pode sair para a rede");
    await base?.$disconnect();
  });

  test("percurso: rascunho de correcção, emissão com outro número e documentStatus C para a AGT", async () => {
    const c = await newCompany();
    const { seriesCode } = await newSeries(c, "FT");
    const rejected = await rejectedInvoice(c);
    assert.equal(rejected.agtNo, `FT ${seriesCode}/1`);

    const r = createCorrection(rejected.doc, rejected.agtNo, `doc-${randomUUID()}`, new Date().toISOString(), TODAY);
    assert.ok(r.ok);
    await writeAll(c, [r.value.rejected, r.value.correction]);
    assert.equal((await stored(c, r.value.correction.id)).row.agtCorrectsDocumentId, rejected.doc.id);
    // O rejeitado só ganhou a ligação: número, estado e conteúdo fiscal ficam.
    const after = await stored(c, rejected.doc.id);
    assert.equal(after.row.agtState, "rejected");
    assert.equal(after.row.number, rejected.doc.number);
    assert.deepEqual(after.doc.links.at(-1)?.relation, "corrected_by");

    const issued = await issueDraft(c, (await stored(c, r.value.correction.id)).doc);
    assert.equal(issued.number, `FT ${seriesCode}/2`, "a correcção usa outro número da série; o 1 não volta a ser usado");
    const row = (await stored(c, issued.id)).row;
    assert.equal(row.agtState, "issued_pending_submission");
    assert.equal(row.agtCorrectsDocumentId, rejected.doc.id);

    const [forAgt] = await db(c).$transaction((tx) => createStoredDocumentSource()(tx, c.tenantId, [issued.id]));
    assert.equal(forAgt.documentStatus, "C");
    assert.equal(forAgt.rejectedDocumentNo, rejected.agtNo);
    assert.equal(forAgt.documentNo, `FT ${seriesCode}/2`);

    const info = (await readFiscalInfo(db(c), rejected.doc.id, true))!;
    assert.deepEqual(info.correctedBy, { id: issued.id, number: `FT ${seriesCode}/2` });
    assert.equal(info.canCorrect, false, "já tem correcção");
    assert.deepEqual((await readFiscalInfo(db(c), issued.id, true))!.corrects, { id: rejected.doc.id, agtDocumentNo: rejected.agtNo });

    // Depois de numerada, a ligação não muda (nem pela coluna, nem pelo registo).
    await rejectsWith(db(c).document.updateMany({ where: { id: issued.id }, data: { agtCorrectsDocumentId: null } }), ["23514", "42501"]);
  });

  test("a base recusa: documento não rejeitado, tipo diferente, segunda correcção e documento de outra empresa", async () => {
    const c = await newCompany();
    await newSeries(c, "FT");
    const pending = await issueDraft(c, invoiceDraft());
    const toPending = invoiceDraft({ correction: { documentId: pending.id, number: pending.number! } });
    await rejectsWith(write(c, toPending), ["23514"]);

    const rejected = await rejectedInvoice(c);
    const otherType = newDocument(`doc-${randomUUID()}`, { ...invoiceDraft().draft, documentType: "invoice_receipt", correction: { documentId: rejected.doc.id, number: rejected.agtNo } }, new Date().toISOString());
    await rejectsWith(write(c, otherType), ["23514"]);

    const first = invoiceDraft({ correction: { documentId: rejected.doc.id, number: rejected.agtNo } });
    await write(c, first);
    const second = invoiceDraft({ correction: { documentId: rejected.doc.id, number: rejected.agtNo } });
    await rejectsWith(write(c, second), ["23505"]);

    // Duas correcções ao mesmo tempo para outro rejeitado: só uma fica.
    const another = await rejectedInvoice(c);
    const results = await Promise.allSettled(
      [0, 1].map(() => write(c, invoiceDraft({ correction: { documentId: another.doc.id, number: another.agtNo } }))),
    );
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);

    // Outra empresa não corrige (nem vê) o rejeitado desta.
    const b = await newCompany();
    await rejectsWith(write(b, invoiceDraft({ correction: { documentId: another.doc.id, number: another.agtNo } })), ["23514", "23503"]);

    // A coluna tem de coincidir com o registo.
    await rejectsWith(db(c).document.updateMany({ where: { id: first.id }, data: { agtCorrectsDocumentId: null } }), ["23514"]);
  });

  test("a correcção sai no mesmo ambiente e NIF do rejeitado (série de produção recusada)", async () => {
    const c = await newCompany();
    await newSeries(c, "FT");
    const production = await newSeries(c, "FT", "production");
    const rejected = await rejectedInvoice(c);
    const draft = invoiceDraft({ correction: { documentId: rejected.doc.id, number: rejected.agtNo } });
    await write(c, draft);
    // Numeração forçada directamente com a série de produção: a base recusa.
    await rejectsWith(
      db(c).$transaction(async (tx) => {
        const allocation = await allocateAgtNumber(tx, production.id, { tenantId: c.tenantId, taxRegistrationNumber: c.nif, internalType: "invoice", documentDate: TODAY, environment: "production" });
        const n = Number(allocation.number);
        const doc: StoredDocument = { ...draft, status: "issued", series: `FT ${production.seriesCode}`, sequence: n, number: `FT ${production.seriesCode}/${n}`, issuedAt: new Date().toISOString() };
        await tx.document.updateMany({ where: { id: draft.id }, data: { ...documentColumns(doc), ...agtDocumentColumns(allocation) } });
      }),
      ["23514"],
    );
  });

  test("D1: corrigir é só para quem pode criar notas de crédito", async () => {
    const c = await newCompany();
    await newSeries(c, "FT");
    const rejected = await rejectedInvoice(c);
    const operator: DocumentWriter = { ...c.writer, can: (resource, action) => !(resource === "invoice" && (action === "credit_note" || action === "cancel")) };
    const draft = invoiceDraft({ correction: { documentId: rejected.doc.id, number: rejected.agtNo } });
    await assert.rejects(write(c, draft, operator), { message: NOT_ALLOWED });
    assert.equal(await db(c).document.count({ where: { id: draft.id } }), 0);
    assert.equal((await readFiscalInfo(db(c), rejected.doc.id, false))!.canCorrect, false);
    assert.equal((await readFiscalInfo(db(c), rejected.doc.id, true))!.canCorrect, true);
  });

  test("D3: nota de crédito ou de débito sobre um rejeitado fica recusada", async () => {
    const c = await newCompany();
    await newSeries(c, "FT");
    const rejected = await rejectedInvoice(c);
    for (const kind of ["credit_note", "debit_note"] as const) {
      const r = createAdjustment(rejected.doc, kind, `doc-${randomUUID()}`, new Date().toISOString(), TODAY, [rejected.doc], () => `l-${randomUUID()}`);
      assert.ok(r.ok, r.ok ? "" : r.reasons.join());
      await assert.rejects(writeAll(c, [r.value.origin, r.value.adjustment]), { message: AGT_ORIGIN_REJECTED });
      assert.equal(await db(c).document.count({ where: { id: r.value.adjustment.id } }), 0, kind);
    }
  });
});
