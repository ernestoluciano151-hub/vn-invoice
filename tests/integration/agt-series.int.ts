// Séries da AGT na base de testes (Fase 9, preparado e desligado): numeração concorrente dentro do intervalo
// autorizado, recusas (esgotada, ano, tipo), isolamento entre empresas, pedidos só de acrescentar, séries
// imutáveis, imutabilidade da ligação documento ↔ série (document_guard) e numeração local da pró-forma igual.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
//
// As séries aqui são FIXTURES DE TESTE: códigos «TEST…», respostas escritas à mão marcadas com
// `fixture: "TEST"`. Nenhuma foi atribuída pela AGT e nenhum pedido sai para a rede.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { CompanySettings } from "../../src/modules/company/types.ts";
import { FISCAL_ISSUE_BLOCKED, issueDocument, newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { documentColumns, Refused, writeDocument } from "../../src/modules/documents/repository.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { TenantScopeError } from "../../src/modules/tenancy/domain/tenant-scope.ts";
import type { InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import { loadAgtConfig } from "../../src/modules/agt/config/environments.ts";
import { toAgtDocumentType, type InternalDocumentType } from "../../src/modules/agt/mapping/document-types.ts";
import { canTransition, type AgtDocumentState } from "../../src/modules/agt/submission/state-machine.ts";
import { agtDocumentColumns, SeriesExhaustedError, type AllocationContext } from "../../src/modules/agt/series/allocator.ts";
import { SeriesUsageError } from "../../src/modules/agt/series/series-policy.ts";
import { parseSeriesFEResult } from "../../src/modules/agt/series/series-result.ts";
import { allocateAgtNumber, listStoredSeries, recordSeriesRequest, storeAuthorisedSeries } from "../../src/modules/agt/series/series-repository.ts";
import { AgtDisabledError, listSeries, requestSeries } from "../../src/modules/agt/series/series-service.ts";
import { openEntitlements } from "../support/entitlements.ts";

const url = process.env.TEST_DATABASE_URL;
const TODAY = "2026-11-03";
const NOW = "2026-11-03T10:00:00.000Z";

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

const draftOf = (type: InternalDocumentType, issueDate = TODAY): InvoiceDraft =>
  ({ documentType: type, issueDate, dueDate: issueDate, customer: null, lines: [], notes: "" }) as unknown as InvoiceDraft;

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

/** Documento numerado (como ficaria depois da emissão) com a numeração local «FT <série>/<n>». */
function issuedDoc(type: InternalDocumentType, seriesCode: string, n: number, issueDate = TODAY): StoredDocument {
  const d = newDocument(`doc-${randomUUID()}`, draftOf(type, issueDate), NOW);
  const series = `${toAgtDocumentType(type) ?? "XX"} ${seriesCode}`;
  return { ...d, status: "issued", series, sequence: n, number: `${series}/${n}`, issuedAt: NOW };
}

const STATES: AgtDocumentState[] = [
  "issued_pending_submission",
  "submitted",
  "pending_validation",
  "validated",
  "rejected",
  "correction_required",
  "cancelled",
];

describe("séries da AGT na base de dados", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const A = `agt-a-${randomUUID()}`;
  const B = `agt-b-${randomUUID()}`;
  const nifA = `5${randomInt(100_000_000, 1_000_000_000)}`;
  const nifB = `${nifA}9`;
  let seriesA = ""; // FT, 1..10
  let seriesNarrow = ""; // FT, 100..102
  let fetchCalls = 0;
  const realFetch = globalThis.fetch;

  /** Pedido e resposta guardados (fixture TEST) e série gravada a partir deles. */
  async function authorise(tenantId: string, nif: string, o: { code: string; type?: string; year?: number; first: number; last: number }) {
    const db = scopedToTenant(base, tenantId);
    const requestBody = {
      fixture: "TEST",
      taxRegistrationNumber: nif,
      seriesYear: o.year ?? 2026,
      documentType: o.type ?? "FT",
      establishmentNumber: "SEDE",
      seriesContingencyIndicator: "N",
    };
    const responseBody = {
      fixture: "TEST",
      seriesFEResult: { seriesCode: o.code, authorizedQuantity: o.last - o.first + 1, firstDocumentNo: o.first, lastDocumentNo: o.last },
    };
    return db.$transaction(async (tx) => {
      const request = await recordSeriesRequest(tx, tenantId, {
        service: "solicitarSerie",
        environment: "homologation",
        submissionUuid: randomUUID(),
        requestedBy: "user-teste",
        requestBody,
        outcome: "ok",
        httpStatus: 200,
        responseBody,
      });
      const row = await storeAuthorisedSeries(tx, tenantId, {
        requestId: request.id,
        environment: "homologation",
        taxRegistrationNumber: nif,
        seriesYear: requestBody.seriesYear,
        documentType: requestBody.documentType,
        establishmentNumber: "SEDE",
        contingency: false,
        result: parseSeriesFEResult(responseBody),
      });
      return row.id;
    });
  }

  const ctxA = (over: Partial<AllocationContext> = {}): AllocationContext => ({
    tenantId: A,
    taxRegistrationNumber: nifA,
    internalType: "invoice",
    documentDate: TODAY,
    environment: "homologation",
    ...over,
  });

  /** Uma emissão: bloqueio, número seguinte e documento gravado, na mesma transacção. */
  function issueInSeries(tenantId: string, seriesId: string, ctx: AllocationContext, seriesCode: string) {
    return scopedToTenant(base, tenantId).$transaction(async (tx) => {
      const allocation = await allocateAgtNumber(tx, seriesId, ctx);
      const doc = issuedDoc(ctx.internalType, seriesCode, Number(allocation.number), ctx.documentDate);
      await tx.document.create({ data: { tenantId, id: doc.id, ...documentColumns(doc), ...agtDocumentColumns(allocation) } });
      return { allocation, doc };
    });
  }

  before(async () => {
    // Espião da rede: um endereço «data:» (o motor do PDF carrega assim o seu WebAssembly) não sai da
    // máquina e passa; qualquer outro conta e falha.
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (target.startsWith("data:")) return realFetch(input, init);
      fetchCalls += 1;
      throw new Error("rede proibida nos testes");
    }) as typeof fetch;
    base = createPrismaClient(url!);
    for (const id of [A, B]) await base.organization.create({ data: { id, name: id, slug: id, createdAt: new Date() } });
    await scopedToTenant(base, A).companyProfile.create({ data: { tenantId: A, name: "A", taxId: nifA, data: company(nifA) as never } });
    await scopedToTenant(base, B).companyProfile.create({ data: { tenantId: B, name: "B", taxId: nifB, data: company(nifB) as never } });
    seriesA = await authorise(A, nifA, { code: "TESTFT2026A", first: 1, last: 10 });
    seriesNarrow = await authorise(A, nifA, { code: "TESTFT2026N", first: 100, last: 102 });
  });

  after(async () => {
    globalThis.fetch = realFetch;
    // A base de testes é descartável: séries, pedidos e documentos numerados ficam (não se apagam, de propósito).
    await base?.$disconnect();
  });

  test("10 emissões em simultâneo na série 1..10 dão 1..10, sem buracos nem repetidos; a 11.ª é recusada", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => issueInSeries(A, seriesA, ctxA(), "TESTFT2026A")));
    const numbers = results.map((r) => Number(r.allocation.number)).sort((x, y) => x - y);
    assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const rows = await scopedToTenant(base, A).document.findMany({ where: { agtSeriesId: seriesA }, orderBy: { agtNumber: "asc" } });
    assert.deepEqual(
      rows.map((r) => r.agtDocumentNo),
      numbers.map((n) => `FT TESTFT2026A/${n}`),
    );
    assert.ok(rows.every((r) => r.agtState === "issued_pending_submission"));
    await assert.rejects(issueInSeries(A, seriesA, ctxA(), "TESTFT2026A"), SeriesExhaustedError);
    assert.equal(await scopedToTenant(base, A).document.count({ where: { agtSeriesId: seriesA } }), 10);
  });

  test("intervalo que não começa em 1: começa no firstDocumentNo e acaba no lastDocumentNo", async () => {
    const got: string[] = [];
    for (let i = 0; i < 3; i += 1) got.push((await issueInSeries(A, seriesNarrow, ctxA(), "TESTFT2026N")).allocation.documentNo);
    assert.deepEqual(got, ["FT TESTFT2026N/100", "FT TESTFT2026N/101", "FT TESTFT2026N/102"]);
    await assert.rejects(issueInSeries(A, seriesNarrow, ctxA(), "TESTFT2026N"), SeriesExhaustedError);
  });

  test("ano errado (E38) e tipo errado (E37) são recusados antes de gravar", async () => {
    const id = await authorise(A, nifA, { code: "TESTFT2026Y", first: 1, last: 5 });
    await assert.rejects(issueInSeries(A, id, ctxA({ documentDate: "2027-01-05" }), "TESTFT2026Y"), /E38/);
    await assert.rejects(issueInSeries(A, id, ctxA({ internalType: "credit_note" }), "TESTFT2026Y"), /E37/);
    await assert.rejects(issueInSeries(A, id, ctxA({ internalType: "proforma" }), "TESTFT2026Y"), SeriesUsageError);
    await assert.rejects(issueInSeries(A, id, ctxA({ environment: "production" }), "TESTFT2026Y"), /ambiente/);
    assert.equal(await scopedToTenant(base, A).document.count({ where: { agtSeriesId: id } }), 0);
  });

  test("a base recusa uma ligação que não confere com a série, mesmo sem passar pelo código", async () => {
    const id = await authorise(A, nifA, { code: "TESTFT2026D", first: 1, last: 5 });
    const a = scopedToTenant(base, A);
    const link = (n: number, over: Record<string, unknown> = {}) => ({
      agtSeriesId: id,
      agtNumber: BigInt(n),
      agtDocumentNo: `FT TESTFT2026D/${n}`,
      agtState: "issued_pending_submission",
      ...over,
    });
    const insert = (doc: StoredDocument, l: Record<string, unknown>) =>
      a.document.create({ data: { tenantId: A, id: doc.id, ...documentColumns(doc), ...l } as never });

    await rejectsWith(insert(issuedDoc("invoice", "X1", 1), link(6)), "23514"); // fora do intervalo
    await rejectsWith(insert(issuedDoc("invoice", "X2", 1), link(1, { agtDocumentNo: "FT TESTFT2026D/01" })), "23514"); // zero à esquerda
    await rejectsWith(insert(issuedDoc("invoice", "X3", 1), link(1, { agtState: "validated" })), "23514"); // nunca nasce validado
    await rejectsWith(insert(issuedDoc("credit_note", "X4", 1), link(1, { agtDocumentNo: "FT TESTFT2026D/1" })), "23514"); // tipo
    await rejectsWith(insert(issuedDoc("invoice", "X5", 1, "2027-01-05"), link(1)), "23514"); // ano
    await rejectsWith(insert(issuedDoc("proforma", "X6", 1), link(1)), "23514"); // pró-forma
    await rejectsWith(insert(newDocument(`doc-${randomUUID()}`, draftOf("invoice"), NOW), link(1)), "23514"); // rascunho
    await rejectsWith(insert(issuedDoc("invoice", "X7", 1), { agtSeriesId: id }), "23514"); // colunas incompletas

    await insert(issuedDoc("invoice", "X8", 1), link(1));
    await rejectsWith(insert(issuedDoc("invoice", "X9", 1), link(1)), "23505"); // número repetido na série
  });

  test("depois de numerado: série, número e documentNo AGT não mudam; o estado só segue a máquina de estados", async () => {
    const { doc } = await issueInSeries(A, await authorise(A, nifA, { code: "TESTFT2026S", first: 1, last: 5 }), ctxA(), "TESTFT2026S");
    const a = scopedToTenant(base, A);
    const set = (data: Record<string, unknown>) => a.document.updateMany({ where: { id: doc.id }, data: data as never });

    await rejectsWith(set({ agtNumber: 2n, agtDocumentNo: "FT TESTFT2026S/2" }), "42501");
    await rejectsWith(set({ agtDocumentNo: "FT TESTFT2026S/1 " }), "42501");
    await rejectsWith(set({ agtSeriesId: null, agtNumber: null, agtDocumentNo: null, agtState: null }), "42501");
    await rejectsWith(set({ agtSeriesId: seriesNarrow }), "42501");
    await rejectsWith(set({ agtState: "validated" }), "42501"); // não salta a submissão
    await set({ agtState: "submitted" });
    await set({ agtState: "pending_validation" });
    await set({ agtState: "validated" });
    await rejectsWith(set({ agtState: "rejected" }), "42501");
    await rejectsWith(set({ agtState: "issued_pending_submission" }), "42501");
    await set({ agtState: "cancelled" });
    await rejectsWith(set({ agtState: "submitted" }), "42501");
    await rejectsWith(a.document.deleteMany({ where: { id: doc.id } }), "42501");
  });

  test("as tabelas da base (transições e tipos) coincidem com o código", async () => {
    for (const from of STATES) {
      for (const to of STATES) {
        const [{ allowed }] = await base.$queryRaw<{ allowed: boolean }[]>`select agt_state_transition_allowed(${from}, ${to}) as allowed`;
        assert.equal(allowed, canTransition(from, to), `${from} → ${to}`);
      }
    }
    const internal: InternalDocumentType[] = [
      "invoice",
      "invoice_receipt",
      "proforma",
      "credit_note",
      "debit_note",
      "receipt",
      "advance_invoice",
      "global_invoice",
      "self_billing",
      "transport_guide",
      "order",
    ];
    for (const t of internal) {
      const [{ code }] = await base.$queryRaw<{ code: string | null }[]>`select agt_document_type_for(${t}) as code`;
      assert.equal(code, toAgtDocumentType(t), t);
    }
  });

  test("B não vê, não usa e não grava séries nem pedidos de A", async () => {
    const b = scopedToTenant(base, B);
    assert.deepEqual(await b.agtSeries.findMany(), []);
    assert.deepEqual(await b.agtSeriesRequest.findMany(), []);
    assert.equal(await b.agtSeries.findFirst({ where: { id: seriesA } }), null);
    assert.deepEqual(await b.$transaction((tx) => listStoredSeries(tx)), []);
    assert.ok((await scopedToTenant(base, A).$transaction((tx) => listStoredSeries(tx))).length >= 2);
    await assert.rejects(b.agtSeries.findMany({ where: { tenantId: A } }), TenantScopeError);
    await assert.rejects(b.agtSeriesRequest.create({ data: { tenantId: A } as never }), TenantScopeError);
    assert.equal((await b.agtSeries.updateMany({ where: { id: seriesA }, data: { agtStatus: "F" } })).count, 0);
    assert.equal((await b.agtSeries.deleteMany({ where: { id: seriesA } })).count, 0);

    // Numerar na série de A a partir de B: a série nem é encontrada.
    const ctxB = { ...ctxA(), tenantId: B, taxRegistrationNumber: nifB };
    await assert.rejects(issueInSeries(B, seriesA, ctxB, "TESTFT2026A"), /não existe nesta empresa/);
    // E gravar à força um documento de B ligado à série de A é recusado pela base (chave composta).
    const forged = issuedDoc("invoice", "FORJADO", 1);
    await rejectsWith(
      b.document.create({
        data: { tenantId: B, id: forged.id, ...documentColumns(forged), agtSeriesId: seriesA, agtNumber: 1n, agtDocumentNo: "FT TESTFT2026A/1", agtState: "issued_pending_submission" },
      }),
      "23503",
    );
    // Mesmo a série de A guardada noutra empresa (mesmo código) é outra série: a de A fica intacta.
    const sameCodeInB = await authorise(B, nifB, { code: "TESTFT2026A", first: 1, last: 2 });
    assert.notEqual(sameCodeInB, seriesA);
    assert.equal(await scopedToTenant(base, A).document.count({ where: { agtSeriesId: seriesA } }), 10);
  });

  test("pedidos só de acrescentar; série com dados autorizados imutáveis e que confere com o pedido", async () => {
    const a = scopedToTenant(base, A);
    const req = await a.agtSeriesRequest.findFirstOrThrow({ where: { service: "solicitarSerie" } });
    await rejectsWith(a.agtSeriesRequest.updateMany({ where: { id: req.id }, data: { outcome: "timeout" } }), "42501");
    await rejectsWith(a.agtSeriesRequest.deleteMany({ where: { id: req.id } }), "42501");
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_series_request" cascade`), "42501");

    await rejectsWith(a.agtSeries.updateMany({ where: { id: seriesA }, data: { lastDocumentNo: 20n } }), "42501"); // estenderSerie (P-AGT-18)
    await rejectsWith(a.agtSeries.updateMany({ where: { id: seriesA }, data: { seriesCode: "TESTOUTRA" } }), "42501");
    await rejectsWith(a.agtSeries.deleteMany({ where: { id: seriesA } }), "42501");
    assert.equal((await a.agtSeries.updateMany({ where: { id: seriesNarrow }, data: { agtStatus: "U" } })).count, 1);

    // Série que não coincide com a resposta guardada, ou sem resposta aceite: recusada.
    await rejectsWith(
      a.$transaction((tx) =>
        storeAuthorisedSeries(tx, A, {
          requestId: req.id,
          environment: "homologation",
          taxRegistrationNumber: nifA,
          seriesYear: 2026,
          documentType: "FT",
          establishmentNumber: "SEDE",
          contingency: false,
          result: { seriesCode: "TESTINVENTADA", authorizedQuantity: 1000n, firstDocumentNo: 1n, lastDocumentNo: 1000n },
        }),
      ),
      "23514",
    );
    const refused = await a.$transaction((tx) =>
      recordSeriesRequest(tx, A, {
        service: "solicitarSerie",
        environment: "homologation",
        submissionUuid: randomUUID(),
        requestedBy: "user-teste",
        requestBody: { fixture: "TEST" },
        outcome: "agt_error",
        httpStatus: 400,
        responseBody: { fixture: "TEST", errorList: [] },
      }),
    );
    await rejectsWith(
      a.$transaction((tx) =>
        storeAuthorisedSeries(tx, A, {
          requestId: refused.id,
          environment: "homologation",
          taxRegistrationNumber: nifA,
          seriesYear: 2026,
          documentType: "FT",
          establishmentNumber: "SEDE",
          contingency: false,
          result: { seriesCode: "TESTRECUSADA", authorizedQuantity: 1n, firstDocumentNo: 1n, lastDocumentNo: 1n },
        }),
      ),
      "23514",
    );
    // O modo mock e o desligado nunca ficam registados como pedidos à AGT.
    for (const environment of ["mock", "disabled"]) {
      await rejectsWith(
        a.agtSeriesRequest.create({
          data: { tenantId: A, service: "solicitarSerie", environment, requestedBy: "user-teste", requestBody: { fixture: "TEST" }, outcome: "ok", httpStatus: 200 },
        }),
        "23514",
      );
    }
  });

  test("pró-forma: a numeração local continua igual e sem colunas AGT; a factura continua bloqueada", async () => {
    const a = scopedToTenant(base, A);
    const p = newDocument(`doc-${randomUUID()}`, draftOf("proforma"), NOW);
    await a.document.create({ data: { tenantId: A, id: p.id, ...documentColumns(p) } });
    const totals = calculateDocument(p.draft.lines.map(toLineInput), documentTaxRates(p.draft.issueDate, p.draft.issueDate));
    const r = issueDocument(p, { all: [], today: TODAY, now: NOW, companyErrors: [], company: companySnapshot(company(nifA)), totals });
    assert.ok(r.ok);
    const access = { tenantId: A, userId: "user-ana", userName: "Ana Teste", can: () => true, entitlements: openEntitlements() };
    const saved = await a.$transaction((tx) => writeDocument(tx, access, r.value, TODAY));
    assert.equal(saved.series, "PP 2026");
    assert.equal(saved.number, `PP 2026/${saved.sequence}`);
    const row = await a.document.findFirstOrThrow({ where: { id: p.id } });
    assert.deepEqual([row.agtSeriesId, row.agtNumber, row.agtDocumentNo, row.agtState], [null, null, null, null]);

    const inv = newDocument(`doc-${randomUUID()}`, draftOf("invoice"), NOW);
    await a.document.create({ data: { tenantId: A, id: inv.id, ...documentColumns(inv) } });
    const forged: StoredDocument = { ...inv, status: "issued", series: "FT 2026", sequence: 1, number: "FT 2026/1", issuedAt: NOW };
    await assert.rejects(a.$transaction((tx) => writeDocument(tx, access, forged, TODAY)), (e: unknown) => e instanceof Refused && e.message === FISCAL_ISSUE_BLOCKED);
  });

  test("com a AGT desligada (por omissão) os casos de uso recusam e nada sai para a rede", async () => {
    const config = loadAgtConfig({});
    await assert.rejects(
      requestSeries({ config, today: TODAY }, { tenantId: A, requestedBy: "user-teste", taxRegistrationNumber: nifA, seriesYear: 2026, documentType: "FT", establishmentNumber: "SEDE", contingency: false }),
      AgtDisabledError,
    );
    await assert.rejects(listSeries({ config }, { tenantId: A, establishmentNumber: "SEDE" }), AgtDisabledError);
    assert.equal(fetchCalls, 0);
  });
});
