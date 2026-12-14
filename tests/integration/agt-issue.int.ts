// Emissão com número da AGT na base de testes (F4 parte 2, D-41): o número sai da série da AGT na transacção da
// gravação, a conversão corre antes e um documento que não sai não gasta número, a série é escolhida sozinha,
// emissões em simultâneo não repetem números e sem a emissão aberta tudo continua bloqueado.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
//
// As séries são FIXTURES DE TESTE («TEST…», respostas escritas à mão com `fixture: "TEST"`); nenhuma veio da AGT
// e nenhum pedido sai para a rede. A taxa é a regra activa IVA-RATE-01 do catálogo.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { CompanySettings } from "../../src/modules/company/types.ts";
import type { Customer } from "../../src/modules/customers/types.ts";
import { FISCAL_ISSUE_BLOCKED, issueDocument, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { documentColumns, Refused, writeDocument, type DocumentWriter } from "../../src/modules/documents/repository.ts";
import { agtQrPng } from "../../src/modules/agt/mapping/qr-code.ts";
import { renderDocumentPdf } from "../../src/modules/documents/pdf/render.ts";
import { readFiscalInfo } from "../../src/modules/agt/submission/fiscal-info-repository.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { newLine, type DraftLine, type InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import type { DocumentTypeCode } from "../../src/modules/invoicing/config/document-types.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { parseSeriesFEResult } from "../../src/modules/agt/series/series-result.ts";
import { recordSeriesRequest, storeAuthorisedSeries } from "../../src/modules/agt/series/series-repository.ts";
import { createStoredDocumentSource } from "../../src/modules/agt/submission/stored-document-source.ts";
import { openEntitlements } from "../support/entitlements.ts";

const url = process.env.TEST_DATABASE_URL;
const TODAY = "2026-12-07";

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
const catalogLine = (key = "l1"): DraftLine => ({ ...newLine(key, item), quantity: "2" });
const freeLine: DraftLine = { ...newLine("l9"), description: "Linha livre", quantity: "1", unitPrice: "500", taxRateId: "IVA-RATE-01" };

describe("emissão com número da AGT", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  let networkCalls = 0;
  const realFetch = globalThis.fetch;

  type Company = { tenantId: string; nif: string; writer: DocumentWriter };

  async function newCompany(): Promise<Company> {
    const tenantId = `agt-issue-${randomUUID()}`;
    const nif = `5${randomInt(100_000_000, 1_000_000_000)}`;
    await base.organization.create({ data: { id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() } });
    await scopedToTenant(base, tenantId).companyProfile.create({ data: { tenantId, name: "Teste", taxId: nif, data: company(nif) as never } });
    const writer: DocumentWriter = { tenantId, userId: "user-teste", userName: "Pessoa de Teste", can: () => true, entitlements: openEntitlements(), agtIssue: "homologation" };
    return { tenantId, nif, writer };
  }

  /** Série «TEST» guardada como se viesse da AGT, para o tipo e o intervalo pedidos. */
  async function newSeries(c: Company, documentType: string, last = 50, environment: "homologation" | "production" = "homologation") {
    const seriesCode = `TEST${documentType}${randomInt(100_000, 999_999)}`;
    const requestBody = { fixture: "TEST", taxRegistrationNumber: c.nif, seriesYear: 2026, documentType, establishmentNumber: "SEDE", seriesContingencyIndicator: "N" };
    const responseBody = { fixture: "TEST", seriesFEResult: { seriesCode, authorizedQuantity: last, firstDocumentNo: 1, lastDocumentNo: last } };
    await scopedToTenant(base, c.tenantId).$transaction(async (tx) => {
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
      await storeAuthorisedSeries(tx, c.tenantId, {
        requestId: request.id,
        environment,
        taxRegistrationNumber: c.nif,
        seriesYear: 2026,
        documentType,
        establishmentNumber: "SEDE",
        contingency: false,
        result: parseSeriesFEResult(responseBody),
      });
    });
    return seriesCode;
  }

  /** Rascunho gravado e emitido como o editor faz (número local no browser); devolve o pedido de emissão. */
  async function draftAndIssue(c: Company, type: DocumentTypeCode, lines: DraftLine[], extra: Partial<InvoiceDraft> = {}): Promise<StoredDocument> {
    const draft = {
      documentType: type,
      seriesId: "s",
      customer,
      issueDate: TODAY,
      dueDate: TODAY,
      paymentTermId: "net30",
      paymentMethodId: "bank_transfer",
      currency: "AOA",
      notes: "",
      lines,
      ...extra,
    } as InvoiceDraft;
    const now = new Date().toISOString();
    const doc = newDocument(`doc-${randomUUID()}`, draft, now);
    await scopedToTenant(base, c.tenantId).document.create({ data: { tenantId: c.tenantId, id: doc.id, ...documentColumns(doc) } });
    const totals = calculateDocument(lines.map(toLineInput), documentTaxRates(TODAY, TODAY));
    const r = issueDocument(doc, { all: [], today: TODAY, now, companyErrors: [], company: companySnapshot(company(c.nif)), totals, fiscalIssue: true });
    assert.ok(r.ok, r.ok ? "" : r.reasons.join());
    return r.value;
  }

  const write = (c: Company, doc: StoredDocument, writer: DocumentWriter = c.writer) =>
    scopedToTenant(base, c.tenantId).$transaction((tx) => writeDocument(tx, writer, doc, TODAY));

  const row = (c: Company, id: string) => scopedToTenant(base, c.tenantId).document.findFirstOrThrow({ where: { id } });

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

  test("factura: o número é o da série da AGT, as colunas AGT ficam gravadas e o PDF original também", async () => {
    const c = await newCompany();
    const code = await newSeries(c, "FT");
    const saved = await write(c, await draftAndIssue(c, "invoice", [catalogLine()]));
    assert.equal(saved.number, `FT ${code}/1`);
    assert.equal(saved.series, `FT ${code}`);
    assert.equal(saved.sequence, 1);
    const r = await row(c, saved.id);
    assert.equal(r.number, `FT ${code}/1`);
    assert.equal(r.agtDocumentNo, `FT ${code}/1`);
    assert.equal(r.agtNumber, 1n);
    assert.equal(r.agtState, "issued_pending_submission");
    assert.equal(await scopedToTenant(base, c.tenantId).documentPdf.count({ where: { documentId: saved.id } }), 1);

    // QR da AGT desde a emissão (decisão de 14/12/2026): no PDF arquivado, na auditoria e no papel do navegador.
    const db = scopedToTenant(base, c.tenantId);
    const pdf = await db.documentPdf.findFirstOrThrow({ where: { documentId: saved.id } });
    const images = (Buffer.from(pdf.content).toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "document.pdf_archived", targetId: saved.id } });
    assert.equal((audit.metadata as { agtQr?: boolean }).agtQr, true);
    const info = (await readFiscalInfo(db, saved.id))!;
    const qr = await agtQrPng(c.nif, `FT ${code}/1`);
    assert.equal(info.qr?.dataUrl, `data:image/png;base64,${qr.png.toString("base64")}`, "o papel mostra o mesmo QR do PDF");
    assert.equal(qr.url, `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${c.nif}&document=FT%20${code}/1`);

    // O mesmo documento desenhado sem as marcas da AGT tem menos imagens (o QR, com a sua máscara de transparência).
    const bare = await renderDocumentPdf({
      type: saved.type,
      number: saved.number,
      state: "issued",
      company: saved.company!,
      draft: saved.draft,
      totals: saved.totals!,
      rates: documentTaxRates(TODAY, TODAY),
      issuedAt: saved.issuedAt!,
    });
    const bareImages = (bare.content.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
    assert.ok(images > bareImages, `${images} imagens com QR, ${bareImages} sem`);
  });

  test("sem a emissão aberta (produção, outra empresa, mock): continua bloqueada, com série ou sem ela", async () => {
    const c = await newCompany();
    await newSeries(c, "FT");
    const doc = await draftAndIssue(c, "invoice", [catalogLine()]);
    for (const agtIssue of [undefined, null]) {
      await assert.rejects(write(c, doc, { ...c.writer, agtIssue }), (e: unknown) => e instanceof Refused && e.message === FISCAL_ISSUE_BLOCKED);
    }
    assert.equal((await row(c, doc.id)).status, "draft");
  });

  test("um documento que não sai para a AGT não é emitido e não gasta número", async () => {
    const c = await newCompany();
    const code = await newSeries(c, "FT");
    const bad = await draftAndIssue(c, "invoice", [catalogLine(), freeLine]);
    await assert.rejects(write(c, bad), (e: unknown) => e instanceof Refused && /não pode sair para a AGT: linha 2/.test(e.message));
    const r = await row(c, bad.id);
    assert.deepEqual([r.status, r.number, r.agtDocumentNo], ["draft", null, null]);
    const good = await write(c, await draftAndIssue(c, "invoice", [catalogLine()]));
    assert.equal(good.number, `FT ${code}/1`, "o número 1 não se gastou");
  });

  test("série automática: sem série, série de outro ambiente, várias livres ou esgotada, recusa com explicação", async () => {
    const c = await newCompany();
    await newSeries(c, "FR", 50, "production"); // série de produção: nunca serve em homologação
    await assert.rejects(write(c, await draftAndIssue(c, "invoice_receipt", [catalogLine()])), (e: unknown) => e instanceof Refused && /Não há série da AGT para FR de 2026/.test(e.message));

    await newSeries(c, "FT", 1);
    await newSeries(c, "FT", 1);
    await assert.rejects(write(c, await draftAndIssue(c, "invoice", [catalogLine()])), (e: unknown) => e instanceof Refused && /várias séries da AGT livres/.test(e.message));

    const d = await newCompany();
    const only = await newSeries(d, "FT", 1);
    assert.equal((await write(d, await draftAndIssue(d, "invoice", [catalogLine()]))).number, `FT ${only}/1`);
    await assert.rejects(write(d, await draftAndIssue(d, "invoice", [catalogLine()])), (e: unknown) => e instanceof Refused && /esgotou/.test(e.message));
  });

  test("cinco emissões ao mesmo tempo: números seguidos, sem repetir", async () => {
    const c = await newCompany();
    const code = await newSeries(c, "FT");
    const docs = await Promise.all(Array.from({ length: 5 }, () => draftAndIssue(c, "invoice", [catalogLine()])));
    const saved = await Promise.all(docs.map((d) => write(c, d)));
    assert.deepEqual(saved.map((d) => d.number).sort(), [1, 2, 3, 4, 5].map((n) => `FT ${code}/${n}`).sort());
  });

  test("nota de crédito: série NC própria e, na conversão, a referência ao número AGT da factura", async () => {
    const c = await newCompany();
    const ft = await newSeries(c, "FT");
    const nc = await newSeries(c, "NC");
    const invoice = await write(c, await draftAndIssue(c, "invoice", [catalogLine()]));
    const line = { ...invoice.draft.lines[0], key: "n1", originLineKey: invoice.draft.lines[0].key };
    const origin = { documentId: invoice.id, number: invoice.number!, type: "invoice" as const, issueDate: TODAY, mention: "rectificação" as const, reason: "Devolução" };
    const credit = await write(c, await draftAndIssue(c, "credit_note", [line], { origin, paymentTermId: "immediate" }));
    assert.equal(credit.number, `NC ${nc}/1`);

    const source = createStoredDocumentSource();
    const [converted] = await scopedToTenant(base, c.tenantId).$transaction((tx) => source(tx, c.tenantId, [credit.id]));
    assert.equal(converted.documentType, "NC");
    assert.deepEqual(converted.lines[0].reference, { reference: `FT ${ft}/1`, reason: "Devolução" });
  });
});
