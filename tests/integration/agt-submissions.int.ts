// Submissões à AGT na base de testes (D-41, docs/agt/plano-homologacao.md passos 1 e 2): pedidos de até 30
// documentos da mesma empresa e NIF, reenvio com o mesmo submissionUUID, consulta de estado até ao resultado,
// recusa, cancelamento, desistência, duas tarefas ao mesmo tempo, isolamento entre empresas e as guardas da base.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
//
// A «AGT» aqui é um FetchLike falso escrito no teste; as respostas têm a forma da documentação AGT-FE e NENHUMA
// veio da AGT. Séries «TEST…», NIFs e chaves gerados no momento, documentos com a taxa fictícia de 10% dos testes
// do módulo. Qualquer pedido à rede verdadeira falha o teste.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { CompanySettings } from "../../src/modules/company/types.ts";
import { newDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { documentColumns } from "../../src/modules/documents/repository.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import type { InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { AgtConfigError, loadAgtConfig } from "../../src/modules/agt/config/environments.ts";
import { InMemoryTaxpayerKeyProvider, UnavailableTaxpayerKeyProvider } from "../../src/modules/agt/keys/key-provider.ts";
import type { IssuedDocumentForAgt } from "../../src/modules/agt/mapping/register-invoice.ts";
import { SigningKey, verifyJws } from "../../src/modules/agt/signing/jws.ts";
import { agtDocumentColumns } from "../../src/modules/agt/series/allocator.ts";
import { parseSeriesFEResult } from "../../src/modules/agt/series/series-result.ts";
import { allocateAgtNumber, recordSeriesRequest, storeAuthorisedSeries } from "../../src/modules/agt/series/series-repository.ts";
import { SUBMISSION_TRANSITIONS, type SubmissionStatus } from "../../src/modules/agt/submission/outcomes.ts";
import { createAgtSubmissionWorker, type AgtDocumentSource } from "../../src/modules/agt/submission/submission-worker.ts";
import { checkDocumentAtAgt } from "../../src/modules/agt/submission/document-check.ts";
import { DbTaxpayerKeyProvider, storeCredential, type CredentialDb } from "../../src/modules/agt/keys/credential-repository.ts";
import { readTaxpayerKeyFile } from "../../src/modules/agt/keys/taxpayer-key-file.ts";
import { createStoredDocumentSource } from "../../src/modules/agt/submission/stored-document-source.ts";
import { createAgtWorkerFromEnv } from "../../src/modules/agt/submission/worker-startup.ts";
import { todayInLuanda } from "../../src/modules/invoicing/config/commercial-terms.ts";
import { addDays } from "../../src/modules/agt/submission/document-list.ts";
import { agtReviewView } from "../../src/modules/platform-admin/agt-review-store.ts";
import { AGT_RELEASE_MESSAGES, releaseAbandonedSubmission } from "../../src/modules/platform-admin/agt-release-store.ts";
import { RELEASE_MESSAGES } from "../../src/modules/agt/submission/release.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAgtStates, readFiscalInfo } from "../../src/modules/agt/submission/fiscal-info-repository.ts";
import { issuanceTotals } from "../../src/modules/fiscal-engine/issuance.ts";
import { newLine, type DraftLine } from "../../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import type { Customer } from "../../src/modules/customers/types.ts";

const url = process.env.TEST_DATABASE_URL;
const TODAY = "2026-11-03";
const NOW = "2026-11-03T10:00:00.000Z";

const ENV = {
  AGT_ENVIRONMENT: "homologation",
  AGT_BASE_URL: "https://agt-falsa.invalid",
  AGT_USERNAME: "teste",
  AGT_PASSWORD: "teste",
  AGT_SOFTWARE_VALIDATION_NUMBER: "TEST-0",
  AGT_SOFTWARE_PRIVATE_KEY_PATH: "/nao/usado/nos/testes.pem",
  AGT_SIGNATURE_VERSION: "1",
};
const config = loadAgtConfig(ENV);

const softwarePair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const softwareKeys = { getSoftwareKey: async () => SigningKey.fromKeyObject(softwarePair.privateKey, "software-teste") };
const taxpayerKeys = new InMemoryTaxpayerKeyProvider();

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

/** Documento numerado com a numeração local, como ficaria depois da emissão. */
function issuedDoc(seriesCode: string, n: number): StoredDocument {
  const draft = { documentType: "invoice", issueDate: TODAY, dueDate: TODAY, customer: null, lines: [], notes: "" } as unknown as InvoiceDraft;
  const d = newDocument(`doc-${randomUUID()}`, draft, NOW);
  const series = `FT ${seriesCode}L`;
  return { ...d, status: "issued", series, sequence: n, number: `${series}/${n}`, issuedAt: NOW };
}

/**
 * Documento com linhas e totais do Fiscal Engine, como a emissão os congela, para a conversão verdadeira (F4).
 * Usa a regra activa IVA-RATE-01 do catálogo; o cliente e o artigo são de teste.
 */
function issuedWithLines(lines: DraftLine[]) {
  return (seriesCode: string, n: number): StoredDocument => {
    const doc = issuedDoc(seriesCode, n);
    const customer = { id: "c-teste", name: "Cliente de Teste", taxId: "5000000000", email: "", phone: "", address: "", municipality: "Luanda", province: "Luanda", country: "Angola" } as Customer;
    const draft = { ...doc.draft, customer, currency: "AOA" as const, lines };
    return { ...doc, draft, totals: issuanceTotals(lines.map(toLineInput), TODAY).totals };
  };
}

const catalogLine: DraftLine = {
  ...newLine("l1", { id: "i-teste", code: "TESTE-1", type: "service", name: "Serviço de teste", unit: "serviço", unitPrice: "1000", taxRuleId: "IVA-RATE-01" }),
  quantity: "2",
};

/** Conversão de teste (a verdadeira é o F4): a mesma linha fictícia para todos, com o documentNo gravado. */
const fixtureSource: AgtDocumentSource = async (tx, _tenantId, ids) => {
  const rows = await tx.document.findMany({ where: { id: { in: [...ids] } }, select: { agtDocumentNo: true } });
  return rows.map(
    (r): IssuedDocumentForAgt => ({
      documentNo: r.agtDocumentNo!,
      documentStatus: "N",
      documentDate: TODAY,
      documentType: "FT",
      systemEntryDate: NOW,
      customerTaxID: null,
      customerCountry: "AO",
      companyName: "Cliente de Teste",
      lines: [
        {
          lineNumber: 1,
          operationType: "SG",
          productCode: "TESTE-1",
          productDescription: "Serviço de teste",
          quantity: "1",
          unitOfMeasure: "UN",
          unitPriceBase: "100",
          unitPrice: "100",
          netAmount: "100.00",
          settlementAmount: "0.00",
          // Taxa fictícia de teste; não representa configuração fiscal real.
          taxes: [{ taxType: "IVA", taxCountryRegion: "AO", taxCode: "NOR", taxPercentage: "10", taxContribution: "10.00" }],
        },
      ],
      totals: { taxPayable: "10.00", netTotal: "100.00", grossTotal: "110.00" },
    }),
  );
};

type Call = { service: string; body: Record<string, unknown> };
type Responder = (call: Call) => { status: number; body: unknown } | Error;

/** AGT falsa: regista cada pedido e responde com o que o teste mandar. */
function fakeAgt(responder: Responder) {
  const calls: Call[] = [];
  const fetchImpl = async (target: string, init: RequestInit) => {
    const service = target.split("/").pop()!;
    const call = { service, body: JSON.parse(String(init.body)) as Record<string, unknown> };
    calls.push(call);
    const answer = responder(call);
    if (answer instanceof Error) throw answer;
    return new Response(answer.body === null ? "" : JSON.stringify(answer.body), { status: answer.status });
  };
  return { calls, fetchImpl };
}

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

describe("submissões à AGT na base de dados", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  let networkCalls = 0;
  const realFetch = globalThis.fetch;
  const logs: string[] = [];
  let clock = new Date("2026-11-03T10:00:00.000Z");
  const advance = (ms: number) => (clock = new Date(clock.getTime() + ms));

  type Company = { tenantId: string; nif: string; seriesId: string; seriesCode: string; taxPublic: ReturnType<typeof generateKeyPairSync>["publicKey"] };

  /** Empresa nova com chave de teste e uma série «TEST» de 1 a `last`, guardada como se viesse da AGT. */
  async function newCompany(last = 40): Promise<Company> {
    const tenantId = `agt-sub-${randomUUID()}`;
    const nif = `5${randomInt(100_000_000, 1_000_000_000)}`;
    await base.organization.create({ data: { id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() } });
    const db = scopedToTenant(base, tenantId);
    await db.companyProfile.create({ data: { tenantId, name: "Teste", taxId: nif, data: company(nif) as never } });
    const seriesCode = `TESTFT${randomInt(100_000, 999_999)}`;
    const requestBody = { fixture: "TEST", taxRegistrationNumber: nif, seriesYear: 2026, documentType: "FT", establishmentNumber: "SEDE", seriesContingencyIndicator: "N" };
    const responseBody = { fixture: "TEST", seriesFEResult: { seriesCode, authorizedQuantity: last, firstDocumentNo: 1, lastDocumentNo: last } };
    const seriesId = await db.$transaction(async (tx) => {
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
        seriesYear: 2026,
        documentType: "FT",
        establishmentNumber: "SEDE",
        contingency: false,
        result: parseSeriesFEResult(responseBody),
      });
      return row.id;
    });
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    taxpayerKeys.register(tenantId, nif, SigningKey.fromKeyObject(pair.privateKey, "contribuinte-teste"));
    return { tenantId, nif, seriesId, seriesCode, taxPublic: pair.publicKey };
  }

  /** `count` emissões na série da empresa: número seguinte e documento gravado, na mesma transacção. */
  async function issue(c: Company, count: number, build: (seriesCode: string, n: number) => StoredDocument = issuedDoc): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      ids.push(
        await scopedToTenant(base, c.tenantId).$transaction(async (tx) => {
          const allocation = await allocateAgtNumber(tx, c.seriesId, {
            tenantId: c.tenantId,
            taxRegistrationNumber: c.nif,
            internalType: "invoice",
            documentDate: TODAY,
            environment: "homologation",
          });
          const doc = build(c.seriesCode, Number(allocation.number));
          await tx.document.create({ data: { tenantId: c.tenantId, id: doc.id, ...documentColumns(doc), ...agtDocumentColumns(allocation) } });
          return doc.id;
        }),
      );
    }
    return ids;
  }

  function worker(tenants: Company[], responder: Responder, extra: Partial<Parameters<typeof createAgtSubmissionWorker>[1]> = {}) {
    const agt = fakeAgt(responder);
    const w = createAgtSubmissionWorker(base, {
      config,
      softwareKeys,
      taxpayerKeys,
      documents: fixtureSource,
      tenantIds: tenants.map((t) => t.tenantId),
      fetch: agt.fetchImpl,
      now: () => clock,
      random: () => 0.5,
      log: (m) => logs.push(m),
      ...extra,
    });
    return { w, calls: agt.calls };
  }

  const states = async (c: Company, ids: string[]) =>
    (await scopedToTenant(base, c.tenantId).document.findMany({ where: { id: { in: ids } }, select: { agtState: true } })).map((d) => d.agtState).sort();
  const submissions = (c: Company) => scopedToTenant(base, c.tenantId).agtSubmission.findMany({ orderBy: { createdAt: "asc" }, include: { documents: true } });

  before(async () => {
    globalThis.fetch = (async () => {
      networkCalls += 1;
      throw new Error("rede proibida nos testes");
    }) as typeof fetch;
    base = createPrismaClient(url!);
  });

  after(async () => {
    globalThis.fetch = realFetch;
    assert.equal(networkCalls, 0, "nenhum pedido pode sair para a rede");
    // A base de testes é descartável: pedidos e documentos numerados ficam (não se apagam, de propósito).
    await base?.$disconnect();
  });

  test("a tarefa só nasce em homologação ou em produção com o pedido confirmado (P-AGT-03)", () => {
    const deps = { softwareKeys, taxpayerKeys, documents: fixtureSource };
    assert.throws(() => createAgtSubmissionWorker(base, { ...deps, config: loadAgtConfig({}) }), AgtConfigError);
    assert.throws(() => createAgtSubmissionWorker(base, { ...deps, config: loadAgtConfig({ AGT_ENVIRONMENT: "mock" }) }), AgtConfigError);
    const production = loadAgtConfig({ ...ENV, AGT_ENVIRONMENT: "production", AGT_BASE_URL: "", AGT_ALLOW_PRODUCTION: "true", NODE_ENV: "production" });
    assert.throws(() => createAgtSubmissionWorker(base, { ...deps, config: production }), /P-AGT-03/);
  });

  test("percurso completo: pedido assinado, recebido, em curso e resultado documento a documento", async () => {
    const a = await newCompany();
    const ids = await issue(a, 3);
    const docNos = (await scopedToTenant(base, a.tenantId).document.findMany({ where: { id: { in: ids } }, orderBy: { agtNumber: "asc" } })).map((d) => d.agtDocumentNo!);
    let polls = 0;
    const { w, calls } = worker([a], (call) => {
      if (call.service === "registarFactura") return { status: 200, body: { requestID: "202600000000101" } };
      polls += 1;
      if (polls === 1) return { status: 200, body: { requestID: "202600000000101", resultCode: 8 } };
      return {
        status: 200,
        body: {
          requestID: "202600000000101",
          resultCode: 1,
          documentStatusList: [
            { documentNo: docNos[0], documentStatus: "V" },
            { documentNo: docNos[1], documentStatus: "I", errorList: [{ errorCode: "E12", errorDescription: "lineNumber" }] },
            { documentNo: docNos[2], documentStatus: "V" },
          ],
        },
      };
    });

    assert.deepEqual(await w.prepare(), { submissions: 1, documents: 3, skipped: 0 });
    const [prepared] = await submissions(a);
    assert.equal(prepared.status, "to_send");
    assert.equal(prepared.taxRegistrationNumber, a.nif);
    const body = prepared.requestBody as Record<string, unknown>;
    assert.equal(body.submissionUUID, prepared.submissionUuid);
    assert.equal(body.numberOfEntries, 3);
    assert.equal(verifyJws(body.jwsSignature as string, a.taxPublic).valid, true);
    assert.equal(verifyJws((body.softwareInfo as { jwsSoftwareSignature: string }).jwsSoftwareSignature, softwarePair.publicKey).valid, true);
    assert.deepEqual(await w.prepare(), { submissions: 0, documents: 0, skipped: 0 }, "um documento não entra em dois pedidos");

    assert.equal((await w.processDue()).accepted, 1);
    assert.deepEqual(calls[0].body, body, "sai exactamente o corpo guardado");
    assert.deepEqual(await states(a, ids), ["submitted", "submitted", "submitted"]);
    const accepted = (await submissions(a))[0];
    assert.equal(accepted.status, "to_poll");
    assert.equal(accepted.requestId, "202600000000101");
    assert.equal(accepted.claimedUntil, null);

    assert.equal((await w.processDue()).retried, 0, "a primeira consulta só depois de 1 minuto");
    advance(61_000);
    assert.equal((await w.processDue()).retried, 1);
    assert.equal(calls[1].service, "obterEstado");
    assert.equal(calls[1].body.requestID, "202600000000101");
    assert.equal(verifyJws(calls[1].body.jwsSignature as string, a.taxPublic).valid, true);
    assert.deepEqual(await states(a, ids), ["pending_validation", "pending_validation", "pending_validation"]);

    advance(121_000);
    assert.equal((await w.processDue()).finished, 1);
    assert.deepEqual(await states(a, ids), ["rejected", "validated", "validated"]);
    const done = (await submissions(a))[0];
    assert.equal(done.status, "done");
    assert.equal(done.resultCode, 1);
    const rejected = done.documents.find((d) => d.documentNo === docNos[1])!;
    assert.equal(rejected.documentStatus, "I");
    assert.equal((rejected.errors as { code: string }[])[0].code, "E12");
    const events = await scopedToTenant(base, a.tenantId).agtSubmissionEvent.findMany({ where: { submissionId: done.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(events.map((e) => [e.service, e.outcome, e.httpStatus]), [
      ["registarFactura", "ok", 200],
      ["obterEstado", "ok", 200],
      ["obterEstado", "ok", 200],
    ]);
    assert.equal(calls.length, 3);
  });

  test("31 documentos dão dois pedidos (30 e 1); empresas e NIFs diferentes nunca vão juntos", async () => {
    const a = await newCompany();
    const b = await newCompany();
    await issue(a, 31);
    await issue(b, 2);
    const { w } = worker([a, b], () => ({ status: 503, body: null }));
    assert.deepEqual(await w.prepare(), { submissions: 3, documents: 33, skipped: 0 });
    assert.deepEqual((await submissions(a)).map((s) => s.documents.length).sort((x, y) => x - y), [1, 30]);
    const [ofB] = await submissions(b);
    assert.equal(ofB.taxRegistrationNumber, b.nif);
    assert.equal(ofB.documents.length, 2);
    assert.equal(verifyJws((ofB.requestBody as { jwsSignature: string }).jwsSignature, b.taxPublic).valid, true);
    assert.equal(verifyJws((ofB.requestBody as { jwsSignature: string }).jwsSignature, a.taxPublic).valid, false);
  });

  test("falha de rede: o reenvio leva o MESMO submissionUUID e o mesmo corpo, e só depois do intervalo", async () => {
    const a = await newCompany();
    const ids = await issue(a, 2);
    let sends = 0;
    const { w, calls } = worker([a], () => {
      sends += 1;
      return sends === 1 ? new Error("ECONNRESET") : { status: 200, body: { requestID: "202600000000202" } };
    });
    await w.prepare();
    assert.equal((await w.processDue()).retried, 1);
    assert.deepEqual(await states(a, ids), ["issued_pending_submission", "issued_pending_submission"]);
    assert.equal((await w.processDue()).retried, 0, "nada antes do intervalo");
    advance(121_000);
    assert.equal((await w.processDue()).accepted, 1);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].body, calls[0].body);
    const [s] = await submissions(a);
    assert.equal(s.sendAttempts, 2);
    const events = await scopedToTenant(base, a.tenantId).agtSubmissionEvent.findMany({ where: { submissionId: s.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(events.map((e) => [e.outcome, e.httpStatus]), [
      ["network_error", null],
      ["ok", 200],
    ]);
  });

  test("recusa na recepção: os documentos ficam «correction_required» com os seus erros e não voltam a sair sozinhos", async () => {
    const a = await newCompany();
    const ids = await issue(a, 2);
    const firstNo = (await scopedToTenant(base, a.tenantId).document.findFirst({ where: { id: ids[0] } }))!.agtDocumentNo!;
    const { w } = worker([a], () => ({
      status: 400,
      body: {
        errorList: [
          { idError: "E12", descriptionError: "lineNumber", documentNo: firstNo },
          { idError: "E04", descriptionError: "numberOfEntries errado" },
        ],
      },
    }));
    await w.prepare();
    assert.equal((await w.processDue()).refused, 1);
    assert.deepEqual(await states(a, ids), ["correction_required", "correction_required"]);
    const [s] = await submissions(a);
    assert.equal(s.status, "refused");
    const first = s.documents.find((d) => d.documentId === ids[0])!;
    const second = s.documents.find((d) => d.documentId === ids[1])!;
    assert.deepEqual((first.errors as { code: string }[]).map((e) => e.code), ["E12", "E04"]);
    assert.deepEqual((second.errors as { code: string }[]).map((e) => e.code), ["E04"]);
    assert.equal(first.documentStatus, null, "a recusa na recepção não é um resultado V/I");
    assert.deepEqual(await w.prepare(), { submissions: 0, documents: 0, skipped: 0 });
  });

  test("cancelamento (resultCode 9): os documentos voltam a esperar e saem num pedido novo, com outro UUID", async () => {
    const a = await newCompany();
    const ids = await issue(a, 1);
    const { w } = worker([a], (call) =>
      call.service === "registarFactura" ? { status: 200, body: { requestID: "202600000000303" } } : { status: 200, body: { resultCode: 9 } },
    );
    await w.prepare();
    await w.processDue();
    advance(61_000);
    assert.equal((await w.processDue()).cancelled, 1);
    assert.deepEqual(await states(a, ids), ["issued_pending_submission"]);
    assert.deepEqual(await w.prepare(), { submissions: 1, documents: 1, skipped: 0 });
    const [first, second] = await submissions(a);
    assert.equal(first.status, "cancelled");
    assert.equal(first.resultCode, 9);
    assert.equal(second.status, "to_send");
    assert.notEqual(second.submissionUuid, first.submissionUuid);
  });

  test("E09 no resultado: o documento não é dado como rejeitado e fica para a reconciliação", async () => {
    const a = await newCompany();
    const ids = await issue(a, 1);
    const docNo = (await scopedToTenant(base, a.tenantId).document.findFirst({ where: { id: ids[0] } }))!.agtDocumentNo!;
    const { w } = worker([a], (call) =>
      call.service === "registarFactura"
        ? { status: 200, body: { requestID: "202600000000404" } }
        : {
            status: 200,
            body: { resultCode: 2, documentStatusList: [{ documentNo: docNo, documentStatus: "I", errorList: [{ errorCode: "E09", errorDescription: "já consta" }] }] },
          },
    );
    await w.prepare();
    await w.processDue();
    advance(61_000);
    assert.equal((await w.processDue()).finished, 1);
    assert.deepEqual(await states(a, ids), ["submitted"]);
    assert.ok(logs.some((m) => m.includes(docNo) && m.includes("reconciliação")));
  });

  test("desistência: esgotadas as tentativas, o pedido fica abandonado e os documentos não entram noutro", async () => {
    const a = await newCompany();
    const ids = await issue(a, 1);
    const tiny = { initialDelayMs: 1_000, multiplier: 1, maxDelayMs: 1_000, maxAttempts: 2, throttleMultiplier: 1 };
    const { w, calls } = worker([a], () => ({ status: 503, body: null }), { sendPolicy: tiny });
    await w.prepare();
    assert.equal((await w.processDue()).retried, 1);
    advance(2_000);
    assert.equal((await w.processDue()).gaveUp, 1);
    assert.equal(calls.length, 2);
    assert.equal((await submissions(a))[0].status, "gave_up");
    assert.deepEqual(await states(a, ids), ["issued_pending_submission"]);
    assert.deepEqual(await w.prepare(), { submissions: 0, documents: 0, skipped: 0 });
    advance(60_000);
    assert.equal((await w.processDue()).retried + (await w.processDue()).gaveUp, 0, "um pedido abandonado não volta a sair");
  });

  test("duas tarefas ao mesmo tempo: cada documento num só pedido e cada pedido enviado uma só vez", async () => {
    const a = await newCompany();
    await issue(a, 12);
    const { w: w1, calls: c1 } = worker([a], () => ({ status: 200, body: { requestID: "202600000000505" } }));
    const { w: w2, calls: c2 } = worker([a], () => ({ status: 200, body: { requestID: "202600000000505" } }));
    const [p1, p2] = await Promise.all([w1.prepare(), w2.prepare()]);
    assert.equal(p1.documents + p2.documents, 12);
    const links = await scopedToTenant(base, a.tenantId).agtSubmissionDocument.findMany();
    assert.equal(new Set(links.map((l) => l.documentId)).size, 12);
    assert.equal(links.length, 12);
    await Promise.all([w1.processDue(), w2.processDue()]);
    const sent = [...c1, ...c2].map((c) => c.body.submissionUUID);
    assert.equal(sent.length, (await submissions(a)).length);
    assert.equal(new Set(sent).size, sent.length);
  });

  test("uma volta que caiu a meio: a reserva acaba e outra volta retoma o pedido", async () => {
    const a = await newCompany();
    await issue(a, 1);
    const { w } = worker([a], () => ({ status: 200, body: { requestID: "202600000000606" } }));
    await w.prepare();
    const [s] = await submissions(a);
    // Reserva deixada por uma volta que não acabou.
    await scopedToTenant(base, a.tenantId).agtSubmission.update({
      where: { tenantId_id: { tenantId: a.tenantId, id: s.id } },
      data: { claimedUntil: new Date(clock.getTime() + 60_000), sendAttempts: 1 },
    });
    assert.equal((await w.processDue()).accepted, 0);
    advance(61_000);
    assert.equal((await w.processDue()).accepted, 1);
    assert.equal((await submissions(a))[0].sendAttempts, 2);
  });

  test("isolamento: outra empresa não vê nem altera pedidos, documentos do pedido ou trocas", async () => {
    const a = await newCompany();
    const b = await newCompany();
    await issue(a, 1);
    const { w } = worker([a], () => ({ status: 200, body: { requestID: "202600000000707" } }));
    await w.prepare();
    await w.processDue();
    const db = scopedToTenant(base, b.tenantId);
    const [s] = await submissions(a);
    assert.equal(await db.agtSubmission.count({ where: { id: s.id } }), 0);
    assert.equal(await db.agtSubmissionDocument.count({ where: { submissionId: s.id } }), 0);
    assert.equal(await db.agtSubmissionEvent.count({ where: { submissionId: s.id } }), 0);
    assert.equal((await db.agtSubmission.updateMany({ where: { id: s.id }, data: { nextActionAt: clock } })).count, 0);
    await assert.rejects(db.agtSubmission.findMany({ where: { tenantId: a.tenantId } }), /tenantId diferente/);
  });

  test("guardas da base: transições iguais às do código, corpo imutável, nada se apaga, trocas só de acrescentar", async () => {
    const all = Object.keys(SUBMISSION_TRANSITIONS) as SubmissionStatus[];
    for (const from of all) {
      for (const to of all) {
        const [row] = await base.$queryRaw<{ ok: boolean }[]>`select agt_submission_transition_allowed(${from}, ${to}) as ok`;
        assert.equal(row.ok, SUBMISSION_TRANSITIONS[from].includes(to), `${from} → ${to}`);
      }
    }

    const a = await newCompany();
    const b = await newCompany();
    const [docA, docA2] = await issue(a, 2);
    const { w } = worker([a], () => ({ status: 200, body: { requestID: "202600000000808" } }));
    await w.prepare();
    const db = scopedToTenant(base, a.tenantId);
    const [s] = await submissions(a);
    const key = { tenantId_id: { tenantId: a.tenantId, id: s.id } };

    await rejectsWith(db.agtSubmission.update({ where: key, data: { requestBody: { outro: true } } }), "42501");
    await rejectsWith(db.agtSubmission.update({ where: key, data: { taxRegistrationNumber: b.nif } }), "42501");
    await rejectsWith(db.agtSubmission.update({ where: key, data: { status: "done", requestId: "1" } }), "42501"); // salta a recepção
    await rejectsWith(db.agtSubmission.update({ where: key, data: { status: "to_poll" } }), "23514"); // sem requestID
    await rejectsWith(db.agtSubmission.deleteMany({ where: { id: s.id } }), "42501");
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_submission" cascade`), "42501");
    await rejectsWith(
      db.agtSubmission.create({
        data: { tenantId: a.tenantId, environment: "homologation", taxRegistrationNumber: a.nif, submissionUuid: randomUUID(), requestBody: {}, status: "done", nextActionAt: clock },
      }),
      "23514",
    );

    // Um documento que já está num pedido por acabar não entra noutro; um de outro NIF também não.
    const other = await db.agtSubmission.create({
      data: { tenantId: a.tenantId, environment: "homologation", taxRegistrationNumber: a.nif, submissionUuid: randomUUID(), requestBody: { fixture: "TEST" }, status: "to_send", nextActionAt: clock },
    });
    const docNo = (await db.document.findFirst({ where: { id: docA } }))!.agtDocumentNo!;
    await rejectsWith(db.agtSubmissionDocument.create({ data: { tenantId: a.tenantId, submissionId: other.id, documentId: docA, documentNo: docNo } }), "23505");
    const foreign = await db.agtSubmission.create({
      data: { tenantId: a.tenantId, environment: "homologation", taxRegistrationNumber: b.nif, submissionUuid: randomUUID(), requestBody: { fixture: "TEST" }, status: "to_send", nextActionAt: clock },
    });
    const docNo2 = (await db.document.findFirst({ where: { id: docA2 } }))!.agtDocumentNo!;
    await rejectsWith(db.agtSubmissionDocument.create({ data: { tenantId: a.tenantId, submissionId: foreign.id, documentId: docA2, documentNo: docNo2 } }), "23514");
    await rejectsWith(db.agtSubmissionDocument.create({ data: { tenantId: a.tenantId, submissionId: other.id, documentId: docA2, documentNo: "FT OUTRO/1" } }), "23514");
    await rejectsWith(db.agtSubmissionDocument.deleteMany({ where: { submissionId: s.id } }), "42501");

    // O resultado de um documento grava-se uma vez.
    await w.processDue();
    advance(61_000);
    const link = { tenantId_submissionId_documentId: { tenantId: a.tenantId, submissionId: s.id, documentId: docA } };
    await db.agtSubmissionDocument.update({ where: link, data: { documentStatus: "V" } });
    await rejectsWith(db.agtSubmissionDocument.update({ where: link, data: { documentStatus: "I" } }), "42501");

    const [event] = await db.agtSubmissionEvent.findMany({ where: { submissionId: s.id } });
    await rejectsWith(db.agtSubmissionEvent.updateMany({ where: { id: event.id }, data: { outcome: "timeout", httpStatus: null } }), "42501");
    await rejectsWith(db.agtSubmissionEvent.deleteMany({ where: { id: event.id } }), "42501");
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_submission_event"`), "42501");
  });
  test("conversão verdadeira (F4): os valores congelados saem no pedido; um documento por converter não prende os outros", async () => {
    const a = await newCompany();
    const [good] = await issue(a, 1, issuedWithLines([catalogLine]));
    const free: DraftLine = { ...newLine("l2"), description: "Linha livre sem código", quantity: "1", unitPrice: "500", taxRateId: "IVA-RATE-01" };
    const [bad] = await issue(a, 1, issuedWithLines([free]));
    const [good2] = await issue(a, 1, issuedWithLines([catalogLine]));
    const { w } = worker([a], () => ({ status: 200, body: { requestID: "202600000000901" } }), { documents: createStoredDocumentSource() });

    logs.length = 0;
    assert.deepEqual(await w.prepare(), { submissions: 1, documents: 2, skipped: 1 });
    assert.ok(logs.some((m) => m.includes("AgtConversionError") && m.includes("line_code") && m.includes("line_operation_type")), logs.join("\n"));
    assert.ok(!logs.some((m) => m.includes("Cliente de Teste")), "os registos não levam dados do cliente");

    const [prepared] = await submissions(a);
    assert.deepEqual(prepared.documents.map((d) => d.documentId).sort(), [good, good2].sort());
    const body = prepared.requestBody as { documents: Record<string, unknown>[] };
    const sent = body.documents[0];
    assert.equal(sent.documentType, "FT");
    assert.equal(sent.customerTaxID, "5000000000");
    assert.equal(sent.customerCountry, "AO");
    assert.equal(sent.companyName, "Cliente de Teste");
    assert.deepEqual((sent.lines as Record<string, unknown>[])[0], {
      lineNumber: 1,
      operationType: "SG",
      productCode: "TESTE-1",
      productDescription: "Serviço de teste",
      quantity: 2,
      unitOfMeasure: "serviço",
      unitPriceBase: 1000,
      unitPrice: 1000,
      creditAmount: 2000,
      taxes: [{ taxType: "IVA", taxCountryRegion: "AO", taxCode: "NOR", taxPercentage: 14, taxContribution: 280 }],
      settlementAmount: 0,
    });
    assert.deepEqual(sent.documentTotals, { taxPayable: 280, netTotal: 2000, grossTotal: 2280 });
    assert.deepEqual(await states(a, [bad]), ["issued_pending_submission"], "o documento recusado continua à espera");
  });

  test("informação fiscal (F9): o que a empresa vê de cada documento, e outra empresa não vê nada", async () => {
    const a = await newCompany();
    const b = await newCompany();
    const ids = await issue(a, 2);
    const [waiting] = await issue(b, 1);
    const docNos = (await scopedToTenant(base, a.tenantId).document.findMany({ where: { id: { in: ids } }, orderBy: { agtNumber: "asc" } })).map((d) => d.agtDocumentNo!);
    const { w } = worker([a], (call) =>
      call.service === "registarFactura"
        ? { status: 200, body: { requestID: "202600000000301" } }
        : {
            status: 200,
            body: {
              requestID: "202600000000301",
              resultCode: 1,
              documentStatusList: [
                { documentNo: docNos[0], documentStatus: "V" },
                { documentNo: docNos[1], documentStatus: "I", errorList: [{ errorCode: "E12", errorDescription: "lineNumber" }] },
              ],
            },
          },
    );
    await w.prepare();
    await w.processDue();
    advance(61_000);
    await w.processDue();

    const dbA = scopedToTenant(base, a.tenantId);
    const rejected = (await readFiscalInfo(dbA, ids[1]))!;
    assert.equal(rejected.state, "rejected");
    assert.equal(rejected.agtDocumentNo, docNos[1]);
    assert.equal(rejected.environment, "homologation");
    assert.deepEqual(
      rejected.submissions.map((s) => [s.requestId, s.result, s.errors]),
      [["202600000000301", "I", [{ code: "E12", description: "lineNumber" }]]],
    );
    assert.deepEqual(rejected.events.map((e) => e.label), ["Estado consultado na AGT", "Enviado à AGT"]);
    assert.equal(JSON.stringify(rejected).includes("jws"), false, "nem o corpo assinado nem as assinaturas");
    assert.equal((await readFiscalInfo(dbA, ids[0]))!.state, "validated");
    assert.deepEqual(await readAgtStates(dbA), { [ids[0]]: "validated", [ids[1]]: "rejected" });

    // Documento ainda por enviar: sem pedidos, só o estado.
    const dbB = scopedToTenant(base, b.tenantId);
    const pending = (await readFiscalInfo(dbB, waiting))!;
    assert.equal(pending.state, "issued_pending_submission");
    assert.deepEqual(pending.submissions, []);
    // A empresa B não vê os documentos da A (nem pelo id), e a A não vê os da B.
    assert.equal(await readFiscalInfo(dbB, ids[1]), null);
    assert.equal(await readFiscalInfo(dbA, waiting), null);
    assert.deepEqual(await readAgtStates(dbB), { [waiting]: "issued_pending_submission" });
    // Documento sem série da AGT (numeração local): nada a mostrar.
    const local = issuedDoc("LOCAL", 1);
    await dbA.document.create({ data: { tenantId: a.tenantId, id: local.id, ...documentColumns(local) } });
    assert.equal(await readFiscalInfo(dbA, local.id), null);
  });
  // F8: reconciliação com consultarFactura. As respostas têm a forma da AGT-FE v2 «Consultar Factura»; nenhuma veio da AGT.
  const tinyPolicy = { initialDelayMs: 1_000, multiplier: 1, maxDelayMs: 1_000, maxAttempts: 2, throttleMultiplier: 1 };
  const docNoOf = async (c: Company, id: string) => (await scopedToTenant(base, c.tenantId).document.findFirst({ where: { id }, select: { agtDocumentNo: true } }))!.agtDocumentNo!;
  const checksOf = (c: Company, id: string) => scopedToTenant(base, c.tenantId).agtDocumentCheck.findMany({ where: { documentId: id }, orderBy: { createdAt: "asc" } });

  test("F8: abandonado na consulta de estado, a AGT diz P: fica validado, com a consulta gravada e a penalização à vista", async () => {
    const a = await newCompany();
    const [id] = await issue(a, 1);
    const docNo = await docNoOf(a, id);
    const { w, calls } = worker([a], (call) => {
      if (call.service === "registarFactura") return { status: 200, body: { requestID: "202600000000801" } };
      if (call.service === "obterEstado") return { status: 503, body: null };
      return { status: 200, body: { documentNo: call.body.documentNo, validationStatus: "P", customerAcceptance: "N" } };
    }, { pollPolicy: tinyPolicy });
    await w.prepare();
    await w.processDue();
    assert.deepEqual(await w.reconcile(), { checked: 0, validated: 0, review: 0, retry: 0, skipped: 0 }, "um pedido por acabar não se reconcilia");
    advance(61_000);
    await w.processDue();
    advance(2_000);
    assert.equal((await w.processDue()).gaveUp, 1);
    assert.deepEqual(await states(a, [id]), ["submitted"]);

    assert.deepEqual(await w.reconcile(), { checked: 1, validated: 1, review: 0, retry: 0, skipped: 0 });
    assert.deepEqual(await states(a, [id]), ["validated"]);
    const consult = calls.find((c) => c.service === "consultarFactura")!;
    assert.equal(consult.body.documentNo, docNo);
    assert.equal(consult.body.taxRegistrationNumber, a.nif);
    assert.equal(verifyJws(consult.body.jwsSignature as string, a.taxPublic).valid, true);
    const [check] = await checksOf(a, id);
    assert.equal(check.decision, "validated");
    assert.equal(check.validationStatus, "P");
    assert.equal(check.origin, "automatic");
    assert.equal(check.requestedBy, null);
    assert.equal(check.environment, "homologation");
    assert.deepEqual(check.requestBody, consult.body, "fica gravado exactamente o que saiu");

    const info = (await readFiscalInfo(scopedToTenant(base, a.tenantId), id))!;
    assert.equal(info.state, "validated");
    assert.equal(info.penalty, true);
    // As trocas de envio têm a hora da base e as consultas a do relógio do teste: procura-se a linha, sem ordem.
    assert.ok(info.events.some((e) => e.label === "Consultado na AGT: válido com penalização"));

    assert.deepEqual(await w.reconcile(), { checked: 0, validated: 0, review: 0, retry: 0, skipped: 0 }, "um validado não volta a ser consultado");
    const db = scopedToTenant(base, a.tenantId);
    const key = { tenantId_id: { tenantId: a.tenantId, id: check.id } };
    await rejectsWith(db.agtDocumentCheck.update({ where: key, data: { decision: "unknown", validationStatus: null } }), "42501");
    await rejectsWith(db.agtDocumentCheck.delete({ where: key }), "42501");
  });

  test("F8: abandonado no envio e E93 na consulta: fica como está, vai a revisão e só volta a ser consultado no dia seguinte", async () => {
    const a = await newCompany();
    const [id] = await issue(a, 1);
    const docNo = await docNoOf(a, id);
    let consults = 0;
    const { w } = worker([a], (call) => {
      if (call.service === "registarFactura") return { status: 503, body: null };
      consults += 1;
      return { status: 400, body: { errorList: [{ idError: "E93", descriptionError: `Documento desconhecido (${docNo})` }] } };
    }, { sendPolicy: tinyPolicy });
    await w.prepare();
    await w.processDue();
    advance(2_000);
    assert.equal((await w.processDue()).gaveUp, 1);

    assert.deepEqual(await w.reconcile(), { checked: 1, validated: 0, review: 1, retry: 0, skipped: 0 });
    assert.deepEqual(await states(a, [id]), ["issued_pending_submission"]);
    assert.ok(logs.some((m) => m.includes(docNo) && m.includes("E93") && m.includes("revisão")));
    const info = (await readFiscalInfo(scopedToTenant(base, a.tenantId), id, false, true))!;
    assert.equal(info.needsReview, true);
    assert.equal(info.canConsult, true);
    assert.equal((await checksOf(a, id))[0].decision, "unknown");

    advance(60 * 60_000);
    assert.equal((await w.reconcile()).checked, 0);
    advance(24 * 60 * 60_000);
    assert.equal((await w.reconcile()).checked, 1);
    assert.equal(consults, 2);
  });

  test("envio parado por configuração: 401 e E08 não abandonam nem mandam para correcção; corrigido, sai (15/12/2026)", async () => {
    const a = await newCompany();
    const ids = await issue(a, 2);
    let mode: "401" | "E08" | "503" | "ok" = "401";
    const { w, calls } = worker([a], () => {
      if (mode === "401") return { status: 401, body: null };
      if (mode === "E08") return { status: 400, body: { errorList: [{ idError: "E08", descriptionError: "jwsSoftwareSignature" }] } };
      if (mode === "503") return { status: 503, body: null };
      return { status: 200, body: { requestID: "202600000000909" } };
    }, { sendPolicy: tinyPolicy });
    await w.prepare();
    // Mais voltas paradas do que o limite de tentativas (2): nenhuma conta.
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await w.processDue()).paused, 1);
      advance(2_000);
    }
    mode = "E08";
    assert.equal((await w.processDue()).paused, 1);
    let [sub] = await submissions(a);
    assert.equal(sub.status, "to_send");
    assert.equal(sub.configPauses, 4);
    assert.equal(sub.pausedReason, "HTTP 400 (E08): configuração");
    assert.deepEqual(await states(a, ids), ["issued_pending_submission", "issued_pending_submission"], "nada vai para correcção");
    assert.ok(logs.some((m) => m.includes(sub.submissionUuid) && m.includes("parado por configuração")));

    const review = await agtReviewView(base, clock);
    const paused = review.paused.find((p) => p.submissionUuid === sub.submissionUuid)!;
    assert.equal(paused.reason, "HTTP 400 (E08): configuração");
    assert.equal(paused.documents, 2);
    assert.equal(review.abandoned.some((x) => x.submissionUuid === sub.submissionUuid), false);

    // Uma falha passageira depois das pausas ainda tem as suas tentativas todas.
    advance(2_000);
    mode = "503";
    assert.equal((await w.processDue()).retried, 1);
    [sub] = await submissions(a);
    assert.equal(sub.pausedReason, null, "deixa de estar parado por configuração");
    advance(2_000);
    mode = "ok";
    assert.equal((await w.processDue()).accepted, 1);
    [sub] = await submissions(a);
    assert.equal(sub.status, "to_poll");
    assert.equal(new Set(calls.map((c) => JSON.stringify(c.body))).size, 1, "sempre o mesmo pedido");

    // A base não deixa baixar as pausas nem pôr um motivo num pedido que já saiu.
    const db = scopedToTenant(base, a.tenantId);
    const key = { tenantId_id: { tenantId: a.tenantId, id: sub.id } };
    await rejectsWith(db.agtSubmission.update({ where: key, data: { configPauses: 1 } }), "42501");
    await rejectsWith(db.agtSubmission.update({ where: key, data: { pausedReason: "x" } }), "23514");
  });

  test("«Voltar a enviar»: abandonado no envio, E93 depois do abandono, libertado com motivo e enviado num pedido novo", async () => {
    const saved = clock;
    clock = new Date(Date.now() + 60_000);
    try {
      const a = await newCompany();
      const [id] = await issue(a, 1);
      const docNo = await docNoOf(a, id);
      let agtUp = false;
      const { w, calls } = worker([a], (call) => {
        if (call.service === "registarFactura") return agtUp ? { status: 200, body: { requestID: "202600000000910" } } : { status: 503, body: null };
        return { status: 400, body: { errorList: [{ idError: "E93", descriptionError: `Documento desconhecido (${docNo})` }] } };
      }, { sendPolicy: tinyPolicy });
      const actorId = `equipa-${randomUUID()}`;
      const audit = (entry: { action: string; reason: string; metadata: Record<string, unknown> }) => ({
        action: entry.action,
        actorId,
        actorRole: "PLATFORM_ADMIN",
        targetType: "agt_submission",
        tenantId: a.tenantId,
        reason: entry.reason,
        metadata: entry.metadata as never,
      });
      const release = (submissionUuid: string, reason = "A AGT esteve em baixo; voltou e não tem o documento") =>
        releaseAbandonedSubmission(base, { tenantId: a.tenantId, submissionUuid, reason, actorId, now: clock }, audit);

      await w.prepare();
      await w.processDue();
      advance(2_000);
      assert.equal((await w.processDue()).gaveUp, 1);
      const [abandoned] = await submissions(a);

      // Sem consulta depois do abandono, nada feito.
      assert.deepEqual(await release(abandoned.submissionUuid), { ok: false, error: RELEASE_MESSAGES.needsCheck });
      assert.equal((await agtReviewView(base, clock)).abandoned.find((x) => x.submissionUuid === abandoned.submissionUuid)!.release.allowed, false);

      advance(60_000);
      assert.equal((await w.reconcile()).review, 1);
      assert.equal((await agtReviewView(base, clock)).abandoned.find((x) => x.submissionUuid === abandoned.submissionUuid)!.release.allowed, true);
      assert.deepEqual(await w.prepare(), { submissions: 0, documents: 0, skipped: 0 }, "antes de libertar, o documento continua preso");

      assert.equal((await release(abandoned.submissionUuid, "x")).ok, false, "motivo curto demais");
      assert.deepEqual(await release(randomUUID()), { ok: false, error: AGT_RELEASE_MESSAGES.notFound });
      assert.deepEqual(await release(abandoned.submissionUuid), { ok: true, documents: 1 });
      assert.deepEqual(await release(abandoned.submissionUuid), { ok: false, error: RELEASE_MESSAGES.nothingWaiting }, "uma vez só");
      assert.equal((await agtReviewView(base, clock)).abandoned.some((x) => x.submissionUuid === abandoned.submissionUuid), false, "sai da revisão");

      const platform = await base.platformAuditLog.findFirst({ where: { action: "agt.submission_released", tenantId: a.tenantId } });
      assert.equal(platform?.reason, "A AGT esteve em baixo; voltou e não tem o documento");
      const tenantAudit = await base.auditLog.findFirst({ where: { action: "agt.submission_released", tenantId: a.tenantId } });
      assert.ok(tenantAudit, "a empresa também fica com o registo");
      assert.equal(JSON.stringify(tenantAudit!.metadata).includes("baixo"), false, "sem o motivo interno");

      agtUp = true;
      assert.deepEqual(await w.prepare(), { submissions: 1, documents: 1, skipped: 0 });
      assert.equal((await w.processDue()).accepted, 1);
      const all = await submissions(a);
      assert.equal(all.length, 2);
      assert.equal(all[0].status, "gave_up", "o pedido antigo fica como estava");
      assert.notEqual(all[1].submissionUuid, all[0].submissionUuid);
      assert.equal(all[1].status, "to_poll");
      assert.deepEqual(await states(a, [id]), ["submitted"]);
      assert.equal(calls.filter((c) => c.service === "registarFactura").length, 3);

      // A base: só de acrescentar e só com prova.
      const db = scopedToTenant(base, a.tenantId);
      const [row] = await db.agtSubmissionRelease.findMany({ where: { submissionId: abandoned.id } });
      assert.equal(row.releasedBy, actorId);
      const key = { tenantId_id: { tenantId: a.tenantId, id: row.id } };
      await rejectsWith(db.agtSubmissionRelease.update({ where: key, data: { reason: "outro motivo qualquer" } }), "42501");
      await rejectsWith(db.agtSubmissionRelease.delete({ where: key }), "42501");
      await rejectsWith(
        db.agtSubmissionRelease.create({ data: { tenantId: a.tenantId, submissionId: all[1].id, documentId: id, documentNo: docNo, checkId: row.checkId, releasedBy: actorId, reason: "pedido que chegou à AGT" } }),
        "23514",
      );
    } finally {
      clock = saved;
    }
  });

  test("«Voltar a enviar»: um pedido que chegou à AGT não se liberta, nem com E93", async () => {
    const saved = clock;
    clock = new Date(Date.now() + 60_000);
    try {
      const a = await newCompany();
      const [id] = await issue(a, 1);
      const docNo = await docNoOf(a, id);
      const { w } = worker([a], (call) => {
        if (call.service === "registarFactura") return { status: 200, body: { requestID: "202600000000911" } };
        if (call.service === "obterEstado") return { status: 503, body: null };
        return { status: 400, body: { errorList: [{ idError: "E93", descriptionError: `Documento desconhecido (${docNo})` }] } };
      }, { pollPolicy: tinyPolicy });
      await w.prepare();
      await w.processDue();
      advance(61_000);
      await w.processDue();
      advance(2_000);
      assert.equal((await w.processDue()).gaveUp, 1);
      advance(60_000);
      assert.equal((await w.reconcile()).review, 1);
      const [sub] = await submissions(a);
      const result = await releaseAbandonedSubmission(
        base,
        { tenantId: a.tenantId, submissionUuid: sub.submissionUuid, reason: "tentar outra vez o envio", actorId: "equipa-x", now: clock },
        (entry) => ({ action: entry.action, reason: entry.reason }),
      );
      assert.deepEqual(result, { ok: false, error: RELEASE_MESSAGES.reachedAgt });
      const [check] = await checksOf(a, id);
      await rejectsWith(
        scopedToTenant(base, a.tenantId).agtSubmissionRelease.create({
          data: { tenantId: a.tenantId, submissionId: sub.id, documentId: id, documentNo: docNo, checkId: check.id, releasedBy: "equipa-x", reason: "contornar a regra" },
        }),
        "23514",
      );
    } finally {
      clock = saved;
    }
  });

  test("F8: a AGT pede para abrandar: grava, pára a volta e não muda nada", async () => {
    const a = await newCompany();
    const ids = await issue(a, 2);
    let consults = 0;
    const { w } = worker([a], (call) => {
      if (call.service === "registarFactura") return { status: 503, body: null };
      consults += 1;
      return { status: 429, body: { errorEntry: { errorCode: "E98", errorDescription: "demasiadas solicitações" } } };
    }, { sendPolicy: tinyPolicy });
    await w.prepare();
    await w.processDue();
    advance(2_000);
    await w.processDue();
    assert.deepEqual(await w.reconcile(), { checked: 1, validated: 0, review: 0, retry: 1, skipped: 0 });
    assert.equal(consults, 1, "depois de um pedido para abrandar, a volta pára");
    assert.deepEqual(await states(a, ids), ["issued_pending_submission", "issued_pending_submission"]);
  });

  test("F8: isolamento, documento de outra empresa, sem chave e guarda da base", async () => {
    const a = await newCompany();
    const b = await newCompany();
    const [idA] = await issue(a, 1);
    const [idB] = await issue(b, 1);
    const sendFails = () => ({ status: 503, body: null });
    for (const c of [a, b]) {
      const { w } = worker([c], sendFails, { sendPolicy: tinyPolicy });
      await w.prepare();
      await w.processDue();
    }
    advance(2_000);
    for (const c of [a, b]) await worker([c], sendFails, { sendPolicy: tinyPolicy }).w.processDue();

    const { w, calls } = worker([a], () => ({ status: 200, body: { validationStatus: "V" } }));
    assert.equal((await w.reconcile()).validated, 1);
    assert.deepEqual(await states(b, [idB]), ["issued_pending_submission"], "a tarefa de uma empresa não toca na outra");
    assert.ok(calls.every((c) => c.body.taxRegistrationNumber === a.nif));
    const seenByB = scopedToTenant(base, b.tenantId);
    assert.equal(await seenByB.agtDocumentCheck.count({ where: { documentId: idA } }), 0, "outra empresa não vê as consultas");
    await assert.rejects(seenByB.agtDocumentCheck.findMany({ where: { tenantId: a.tenantId } }), /tenantId diferente/);
    // Desde 15/12/2026 a libertação aponta para a consulta: sem cascade recusa a chave estrangeira, com cascade o gatilho.
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_document_check"`), "0A000");
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_document_check" cascade`), "42501");
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_submission_release"`), "42501");

    const deps = { config, softwareKeys, taxpayerKeys, fetch: fakeAgt(() => ({ status: 200, body: { validationStatus: "V" } })).fetchImpl, now: () => clock, log: (m: string) => logs.push(m) };
    assert.deepEqual(await checkDocumentAtAgt(scopedToTenant(base, b.tenantId), b.tenantId, idA, deps, { origin: "automatic" }), { kind: "not_applicable" });

    const none = fakeAgt(() => ({ status: 200, body: { validationStatus: "V" } }));
    const noKey = await checkDocumentAtAgt(scopedToTenant(base, b.tenantId), b.tenantId, idB, { ...deps, taxpayerKeys: new UnavailableTaxpayerKeyProvider(), fetch: none.fetchImpl }, { origin: "manual", requestedBy: "user-teste" });
    assert.deepEqual(noKey, { kind: "no_key", reason: "A chave AGT da empresa ainda não está guardada no servidor." });
    assert.equal(none.calls.length, 0, "sem chave, nada sai");
    assert.equal((await checksOf(b, idB)).length, 0);

    const manual = await checkDocumentAtAgt(scopedToTenant(base, b.tenantId), b.tenantId, idB, deps, { origin: "manual", requestedBy: "user-teste" });
    assert.equal(manual.kind === "checked" && manual.state, "validated");
    assert.equal((await checksOf(b, idB))[0].requestedBy, "user-teste");

    const dbB = scopedToTenant(base, b.tenantId);
    const row = { documentId: idB, environment: "homologation", origin: "automatic", requestBody: {}, outcome: "timeout", decision: "retry" };
    await rejectsWith(dbB.agtDocumentCheck.create({ data: { tenantId: b.tenantId, documentNo: "FT OUTRO/1", ...row } }), "23514");
    await rejectsWith(dbB.agtDocumentCheck.create({ data: { tenantId: b.tenantId, documentNo: await docNoOf(b, idB), ...row, environment: "production" } }), "23514");
    await rejectsWith(dbB.agtDocumentCheck.create({ data: { tenantId: b.tenantId, documentNo: await docNoOf(b, idB), ...row, decision: "validated" } }), "23514");
  });
  test("F6: a consulta sai assinada com a chave tirada do cofre, e só com ela", async () => {
    const c = await newCompany();
    const [id] = await issue(c, 1);
    const master = randomBytes(32);
    const vaultPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const read = readTaxpayerKeyFile(vaultPair.privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    assert.ok(read.ok);
    const db = scopedToTenant(base, c.tenantId);
    await storeCredential(db as unknown as CredentialDb, { tenantId: c.tenantId, taxRegistrationNumber: c.nif, environment: "homologation", material: read.value, uploadedBy: "equipa-teste", masterKey: master });

    const agt = fakeAgt(() => ({ status: 200, body: { validationStatus: "V" } }));
    const vault = new DbTaxpayerKeyProvider(db as unknown as CredentialDb, "homologation", () => master.toString("base64"));
    const result = await checkDocumentAtAgt(db, c.tenantId, id, { config, softwareKeys, taxpayerKeys: vault, fetch: agt.fetchImpl, now: () => clock }, { origin: "manual", requestedBy: "user-teste" });
    assert.equal(result.kind === "checked" && result.state, "validated");
    assert.equal(agt.calls.length, 1);
    assert.equal(verifyJws(agt.calls[0].body.jwsSignature as string, vaultPair.publicKey).valid, true, "assinada com a chave do cofre");
    assert.equal(verifyJws(agt.calls[0].body.jwsSignature as string, c.taxPublic).valid, false, "e não com outra");

    // Com a chave-mestra errada nada sai, e a interface recebe o motivo.
    const [other] = await issue(c, 1);
    const silent = fakeAgt(() => ({ status: 200, body: { validationStatus: "V" } }));
    const wrong = new DbTaxpayerKeyProvider(db as unknown as CredentialDb, "homologation", () => randomBytes(32).toString("base64"), (m) => logs.push(m));
    const refused = await checkDocumentAtAgt(db, c.tenantId, other, { config, softwareKeys, taxpayerKeys: wrong, fetch: silent.fetchImpl, now: () => clock, log: (m) => logs.push(m) }, { origin: "manual", requestedBy: "user-teste" });
    assert.deepEqual(refused, { kind: "no_key", reason: "Não foi possível abrir a chave AGT guardada. Avise a equipa técnica." });
    assert.equal(silent.calls.length, 0);
  });

  test("F6: a tarefa montada como no arranque assina cada pedido com a chave da empresa tirada do cofre", async () => {
    const withKey = await newCompany();
    const withoutKey = await newCompany();
    const outside = await newCompany();
    const [sentDoc] = await issue(withKey, 1, issuedWithLines([catalogLine]));
    const [waiting] = await issue(withoutKey, 1, issuedWithLines([catalogLine]));
    const [untouched] = await issue(outside, 1, issuedWithLines([catalogLine]));

    const master = randomBytes(32);
    const vaultPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const read = readTaxpayerKeyFile(vaultPair.privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    assert.ok(read.ok);
    const dbWithKey = scopedToTenant(base, withKey.tenantId);
    await storeCredential(dbWithKey as unknown as CredentialDb, { tenantId: withKey.tenantId, taxRegistrationNumber: withKey.nif, environment: "homologation", material: read.value, uploadedBy: "equipa-teste", masterKey: master });

    // A chave do produtor vem de um ficheiro, como no servidor; aqui é uma gerada no momento, numa pasta temporária.
    const dir = mkdtempSync(join(tmpdir(), "vn-agt-teste-"));
    const softwarePath = join(dir, "software.pem");
    writeFileSync(softwarePath, softwarePair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), { mode: 0o600 });
    try {
      const env = {
        ...ENV,
        NODE_ENV: "test",
        AGT_WORKER_ENABLED: "true",
        AGT_SOFTWARE_PRIVATE_KEY_PATH: softwarePath,
        AGT_TRIAL_TENANT_IDS: `${withKey.tenantId},${withoutKey.tenantId}`,
        AGT_KEY_ENCRYPTION_KEY: master.toString("base64"),
      };
      const agt = fakeAgt(() => ({ status: 200, body: { requestID: "202600000000951" } }));
      const startLogs: string[] = [];
      const started = createAgtWorkerFromEnv(base, env, { fetch: agt.fetchImpl, now: () => clock, log: (m) => startLogs.push(m) });
      assert.ok(started.run);
      assert.deepEqual(started.tenantIds, [withKey.tenantId, withoutKey.tenantId]);

      const { prepared, processed } = await started.worker.tick();
      // O documento da empresa sem chave conta como deixado para a volta seguinte.
      assert.deepEqual(prepared, { submissions: 1, documents: 1, skipped: 1 });
      assert.equal(processed.accepted, 1);
      assert.equal(agt.calls.length, 1);
      const body = agt.calls[0].body;
      assert.equal(body.taxRegistrationNumber, withKey.nif);
      assert.equal(verifyJws(body.jwsSignature as string, vaultPair.publicKey).valid, true, "assinado com a chave do cofre");
      assert.equal(verifyJws(body.jwsSignature as string, withKey.taxPublic).valid, false, "e não com outra");
      assert.equal(verifyJws((body.softwareInfo as { jwsSoftwareSignature: string }).jwsSoftwareSignature, softwarePair.publicKey).valid, true);
      assert.deepEqual(await states(withKey, [sentDoc]), ["submitted"]);

      // A empresa do ensaio sem chave fica à espera, com o motivo no log e sem bytes da chave; a de fora nem é vista.
      assert.deepEqual(await states(withoutKey, [waiting]), ["issued_pending_submission"]);
      assert.equal((await submissions(withoutKey)).length, 0);
      assert.ok(startLogs.some((m) => m.includes(withoutKey.tenantId) && m.includes("KeyNotConfiguredError")), startLogs.join("\n"));
      assert.deepEqual(await states(outside, [untouched]), ["issued_pending_submission"]);
      assert.equal((await submissions(outside)).length, 0);
      assert.ok(!startLogs.some((m) => m.includes(master.toString("base64"))), "o log não leva a chave-mestra");

      // Sem o interruptor, ou num servidor de produção, a tarefa nem nasce.
      assert.deepEqual(createAgtWorkerFromEnv(base, { ...env, AGT_WORKER_ENABLED: "false" }), { run: false, reason: null });
      const production = createAgtWorkerFromEnv(base, { ...env, NODE_ENV: "production" });
      assert.equal(production.run, false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("F8 parte 2: reconciliação com listarFacturas", () => {
    // A primeira série nasce hoje (relógio real da base); o relógio da tarefa vai 3 dias à frente, por isso os dias
    // assentes a pedir são hoje e amanhã.
    const day = todayInLuanda(new Date());
    const nextDay = addDays(day, 1);
    const onDay = (seriesCode: string, n: number): StoredDocument => {
      const doc = issuedDoc(seriesCode, n);
      return { ...doc, draft: { ...doc.draft, issueDate: day } };
    };
    const listEntry = (documentNo: string, documentDate = day) => ({
      documentInfo: { supplierTaxRegistrationNumber: "5000000000", documentNo, documentStatus: "N", documentDate, documentType: "FT" },
      customerAcceptance: "N",
    });
    async function moveTo(c: Company, id: string, steps: string[]) {
      const db = scopedToTenant(base, c.tenantId);
      for (const next of steps) {
        const now = (await db.document.findFirst({ where: { id }, select: { agtState: true } }))!.agtState!;
        assert.equal((await db.document.updateMany({ where: { id, agtState: now }, data: { agtState: next } })).count, 1);
      }
    }
    const docNo = async (c: Company, id: string) => (await scopedToTenant(base, c.tenantId).document.findFirst({ where: { id }, select: { agtDocumentNo: true } }))!.agtDocumentNo!;
    const listChecks = (c: Company) => scopedToTenant(base, c.tenantId).agtDocumentListCheck.findMany({ orderBy: [{ documentDate: "asc" }, { createdAt: "asc" }] });

    test("dia completo em duas páginas, assinado com requestedPage; as diferenças vão a revisão e nenhum estado muda", async () => {
      clock = new Date(Date.now() + 3 * 86_400_000);
      const a = await newCompany();
      const other = await newCompany();
      const [listed, missing, rejected, pending] = await issue(a, 4, onDay);
      await moveTo(a, listed, ["submitted", "validated"]);
      await moveTo(a, missing, ["submitted", "validated"]);
      await moveTo(a, rejected, ["submitted", "rejected"]);
      const [otherDoc] = await issue(other, 1, onDay);
      const nos = { listed: await docNo(a, listed), missing: await docNo(a, missing), rejected: await docNo(a, rejected), pending: await docNo(a, pending) };
      // Um número de outra empresa na lista desta é «só na AGT»: a comparação nunca vê documentos de outra empresa.
      const foreign = await docNo(other, otherDoc);
      const phantoms = Array.from({ length: 8 }, (_, i) => `FT FANTASMA${a.seriesCode}/${i + 1}`);
      const firstPage = [nos.listed, nos.rejected, nos.pending, foreign, ...phantoms.slice(0, 6)].map((n) => listEntry(n));
      const secondPage = phantoms.slice(6).map((n) => listEntry(n));
      const { w, calls } = worker([a], (call) => {
        assert.equal(call.service, "listarFacturas");
        if (call.body.queryStartDate === nextDay) return { status: 200, body: { documentListResult: { documentResultCount: 0, documentResultList: [] } } };
        const page = call.body.page === 0 ? firstPage : secondPage;
        return { status: 200, body: { documentListResult: { documentResultCount: 12, documentResultList: page } } };
      });
      const before = await states(a, [listed, missing, rejected, pending]);

      const summary = await w.reconcileLists();
      // 9 só na AGT (8 fantasmas e o da outra empresa), o rejeitado listado e o validado que falta.
      assert.deepEqual(summary, { days: 2, complete: 2, incomplete: 0, differences: 11, skipped: 0 });
      assert.deepEqual(calls.map((c) => [c.body.queryStartDate, c.body.page]), [[day, 0], [day, 1], [nextDay, 0]]);
      for (const call of calls) {
        assert.equal(call.body.tipoListagem, "EMITIDAS");
        assert.equal(call.body.size, 10);
        const signed = verifyJws(call.body.jwsSignature as string, a.taxPublic);
        assert.ok(signed.valid);
        assert.deepEqual(signed.valid && signed.payload, { taxRegistrationNumber: a.nif, queryStartDate: call.body.queryStartDate, queryEndDate: call.body.queryEndDate, requestedPage: call.body.page });
      }
      assert.deepEqual(await states(a, [listed, missing, rejected, pending]), before, "a lista nunca muda o estado");

      const rows = await listChecks(a);
      assert.equal(rows.length, 2);
      assert.equal(rows[0].outcome, "complete");
      assert.equal(rows[0].agtCount, 12);
      assert.equal((rows[0].pages as unknown[]).length, 2);
      const differences = rows[0].differences as { kind: string; documentNo: string }[];
      assert.deepEqual(differences.filter((d) => d.kind !== "only_at_agt"), [
        { kind: "listed_not_registered", documentNo: nos.rejected, agtState: "rejected" },
        { kind: "validated_missing", documentNo: nos.missing },
      ]);
      assert.deepEqual(differences.filter((d) => d.kind === "only_at_agt").map((d) => d.documentNo).sort(), [foreign, ...phantoms].sort());
      assert.deepEqual(rows[1].differences, []);
      assert.equal((await listChecks(other)).length, 0, "a outra empresa não está no ensaio");
      assert.ok(logs.some((m) => m.includes(`lista de ${day}: 11 diferença(s)`)), logs.join("\n"));

      // Dias completos não se repetem.
      const again = await w.reconcileLists();
      assert.equal(again.days, 0);
      assert.equal(calls.length, 3);

      // Só de acrescentar.
      const db = scopedToTenant(base, a.tenantId);
      await rejectsWith(db.agtDocumentListCheck.updateMany({ where: { id: rows[0].id }, data: { differences: [] } }), "42501");
      await rejectsWith(db.agtDocumentListCheck.deleteMany({ where: { id: rows[0].id } }), "42501");
      await rejectsWith(base.$executeRawUnsafe(`truncate "agt_document_list_check"`), "42501");
    });

    test("a AGT pede para abrandar: o dia fica incompleto, a volta pára e só se tenta de novo no dia seguinte", async () => {
      clock = new Date(Date.now() + 3 * 86_400_000);
      const a = await newCompany();
      let throttle = true;
      const { w, calls } = worker([a], () =>
        throttle
          ? { status: 429, body: { errorEntry: { errorCode: "E98", errorDescription: "demasiadas solicitações" } } }
          : { status: 200, body: { documentListResult: { documentResultCount: 0, documentResultList: [] } } },
      );
      assert.deepEqual(await w.reconcileLists(), { days: 1, complete: 0, incomplete: 1, differences: 0, skipped: 0 });
      assert.equal(calls.length, 1, "pára logo no primeiro dia");
      const [row] = await listChecks(a);
      assert.equal(row.outcome, "incomplete");
      assert.match(row.stopReason ?? "", /abrandar/);
      assert.equal(row.agtCount, null);

      // Na mesma hora, o dia já tentado não se repete; o seguinte sim.
      throttle = false;
      assert.deepEqual(await w.reconcileLists(), { days: 1, complete: 1, incomplete: 0, differences: 0, skipped: 0 });
      advance(25 * 3_600_000);
      const later = await w.reconcileLists();
      assert.ok(later.complete >= 1);
      assert.ok((await listChecks(a)).some((r) => r.outcome === "complete" && r.documentDate.toISOString().slice(0, 10) === day));
    });

    test("revisão AGT no backoffice: abandonado, E93, número só na AGT e dia por completar; sai quando se resolve", async () => {
      clock = new Date(Date.now() + 3 * 86_400_000);
      const a = await newCompany();
      const quiet = await newCompany();
      const [id] = await issue(a, 1, onDay);
      await issue(quiet, 1, onDay);
      const number = await docNo(a, id);
      const phantom = `FT FANTASMA${a.seriesCode}/1`;
      let throttle = true;
      const empty = { status: 200, body: { documentListResult: { documentResultCount: 0, documentResultList: [] } } };
      const { w } = worker([a, quiet], (call) => {
        if (call.service === "registarFactura") return { status: 503, body: null };
        if (call.service === "consultarFactura") return { status: 400, body: { errorList: [{ idError: "E93", descriptionError: `Documento desconhecido (${number})` }] } };
        if (call.body.taxRegistrationNumber !== a.nif) return empty;
        if (call.body.queryStartDate === nextDay && throttle) return { status: 429, body: { errorEntry: { errorCode: "E98", errorDescription: "demasiadas solicitações" } } };
        if (call.body.queryStartDate !== day) return empty;
        return { status: 200, body: { documentListResult: { documentResultCount: 1, documentResultList: [listEntry(phantom)] } } };
      }, { sendPolicy: tinyPolicy });
      await w.prepare();
      await w.processDue();
      advance(2_000);
      assert.equal((await w.processDue()).gaveUp, 2);
      assert.equal((await w.reconcile()).review, 2);
      // O 429 do segundo dia de «a» pára a volta; se «quiet» vier depois, fica para a volta seguinte.
      await w.reconcileLists();

      const mine = (view: Awaited<ReturnType<typeof agtReviewView>>, c: Company) => ({
        abandoned: view.abandoned.filter((x) => x.tenantId === c.tenantId),
        unconfirmed: view.unconfirmed.filter((x) => x.tenantId === c.tenantId),
        differences: view.differences.filter((x) => x.tenantId === c.tenantId),
        pendingDays: view.pendingDays.filter((x) => x.tenantId === c.tenantId),
      });
      const review = mine(await agtReviewView(base), a);
      assert.equal(review.abandoned.length, 1);
      assert.deepEqual(review.abandoned[0].waiting, [{ documentNo: number, stateLabel: "A aguardar submissão" }]);
      assert.equal(review.abandoned[0].requestId, null);
      assert.equal(review.unconfirmed.length, 1);
      assert.equal(review.unconfirmed[0].documentNo, number);
      assert.equal(review.unconfirmed[0].label, "A AGT não conhece o documento");
      assert.deepEqual(review.unconfirmed[0].errors, [{ code: "E93", description: `Documento desconhecido (${number})` }]);
      assert.deepEqual(review.differences.map((d) => [d.documentNo, d.label, d.documentDate]), [[phantom, "Número só na AGT", day]]);
      assert.deepEqual(review.pendingDays.map((p) => [p.documentDate, p.attempts]), [[nextDay, 1]]);
      assert.match(review.pendingDays[0].lastReason, /abrandar/);
      assert.equal(review.unconfirmed[0].companyName, review.abandoned[0].companyName);

      // A outra empresa só tem o abandonado e o E93 dela, nunca os casos de «a».
      const other = mine(await agtReviewView(base), quiet);
      assert.ok(other.differences.every((d) => d.documentNo !== phantom));
      assert.equal(other.pendingDays.length, 0);

      // Validado numa consulta posterior, o documento sai do abandonado e das consultas; o dia completo sai dos pendentes.
      await moveTo(a, id, ["submitted", "validated"]);
      throttle = false;
      advance(25 * 3_600_000);
      await w.reconcileLists();
      const after = mine(await agtReviewView(base), a);
      assert.equal(after.abandoned.length, 0);
      assert.equal(after.unconfirmed.length, 0);
      assert.equal(after.pendingDays.length, 0, "o segundo dia ficou completo");
      assert.equal(after.differences.length, 1, "a diferença fica guardada");
    });

    test("NIF diferente (E94) é configuração: pára esta empresa e segue para a próxima; sem chave nada sai", async () => {
      clock = new Date(Date.now() + 3 * 86_400_000);
      const wrong = await newCompany();
      const right = await newCompany();
      const noKey = await newCompany();
      const { w, calls } = worker([wrong, right], (call) =>
        call.body.taxRegistrationNumber === wrong.nif
          ? { status: 422, body: { errorEntry: { errorCode: "E94", errorDescription: "NIF diferente" } } }
          : { status: 200, body: { documentListResult: { documentResultCount: 0, documentResultList: [] } } },
      );
      const summary = await w.reconcileLists();
      assert.equal(summary.incomplete, 1);
      assert.equal(summary.complete, 2);
      assert.equal(calls.filter((c) => c.body.taxRegistrationNumber === wrong.nif).length, 1, "um só pedido para a empresa com o NIF errado");
      assert.match((await listChecks(wrong))[0].stopReason ?? "", /E94/);

      const blocked = worker([noKey], () => ({ status: 200, body: {} }), { taxpayerKeys: new UnavailableTaxpayerKeyProvider() });
      // Sem chave, a empresa pára logo no primeiro dia, sem pedido nem linha gravada.
      assert.deepEqual(await blocked.w.reconcileLists(), { days: 1, complete: 0, incomplete: 0, differences: 0, skipped: 1 });
      assert.equal(blocked.calls.length, 0);
      assert.equal((await listChecks(noKey)).length, 0);
    });
  });
});
