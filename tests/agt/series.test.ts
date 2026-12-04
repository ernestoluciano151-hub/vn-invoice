// Séries da AGT (Fase 9, preparado e desligado): atribuição do número dentro do intervalo autorizado,
// leitura da resposta de solicitarSerie e casos de uso que recusam sem falar com a rede.
// Séries, NIF e códigos aqui são FICTÍCIOS (TEST); nenhum foi atribuído pela AGT.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { agtDocumentColumns, nextAgtNumber, SeriesExhaustedError, type AllocatableSeries, type AllocationContext } from "../../src/modules/agt/series/allocator.ts";
import { SeriesUsageError } from "../../src/modules/agt/series/series-policy.ts";
import { parseSeriesFEResult, SeriesResultError } from "../../src/modules/agt/series/series-result.ts";
import {
  AgtDisabledError,
  AgtMockRefusedError,
  AgtPendingConfirmationError,
  extendSeries,
  listSeries,
  requestSeries,
  type RequestSeriesInput,
} from "../../src/modules/agt/series/series-service.ts";
import { loadAgtConfig, type AgtConfig, type AgtEnvironment } from "../../src/modules/agt/config/environments.ts";

const series: AllocatableSeries = {
  id: "00000000-0000-4000-8000-000000000001",
  tenantId: "empresa-teste",
  environment: "homologation",
  taxRegistrationNumber: "5000000000",
  seriesCode: "TESTFT2026",
  documentType: "FT",
  seriesYear: 2026,
  establishmentNumber: "SEDE",
  contingency: false,
  firstDocumentNo: 1n,
  lastDocumentNo: 3n,
  agtStatus: null,
};
const ctx: AllocationContext = {
  tenantId: "empresa-teste",
  taxRegistrationNumber: "5000000000",
  internalType: "invoice",
  documentDate: "2026-12-04",
  environment: "homologation",
};

test("o primeiro número é o firstDocumentNo; os seguintes somam um; o documentNo não tem zeros à esquerda", () => {
  const first = nextAgtNumber(series, null, ctx);
  assert.deepEqual(first, { seriesId: series.id, documentType: "FT", number: 1n, documentNo: "FT TESTFT2026/1", remaining: 2n });
  const third = nextAgtNumber(series, 2n, ctx);
  assert.equal(third.documentNo, "FT TESTFT2026/3");
  assert.equal(third.remaining, 0n);
  const wide = { ...series, firstDocumentNo: 1000n, lastDocumentNo: 2000n };
  assert.equal(nextAgtNumber(wide, null, ctx).documentNo, "FT TESTFT2026/1000");
  assert.deepEqual(agtDocumentColumns(first), {
    agtSeriesId: series.id,
    agtNumber: 1n,
    agtDocumentNo: "FT TESTFT2026/1",
    agtState: "issued_pending_submission",
  });
});

test("série esgotada: recusa e cita o estenderSerie por especificar (P-AGT-18)", () => {
  assert.throws(() => nextAgtNumber(series, 3n, ctx), (e: unknown) => e instanceof SeriesExhaustedError && /P-AGT-18/.test((e as Error).message));
});

test("tipo errado (E37), ano errado (E38), pró-forma e recibo sem código decidido: recusados", () => {
  assert.throws(() => nextAgtNumber(series, null, { ...ctx, internalType: "credit_note" }), /E37/);
  assert.throws(() => nextAgtNumber(series, null, { ...ctx, documentDate: "2027-01-02" }), /E38/);
  assert.throws(() => nextAgtNumber(series, null, { ...ctx, internalType: "proforma" }), /numeração local/);
  assert.throws(() => nextAgtNumber(series, null, { ...ctx, internalType: "receipt" }), SeriesUsageError);
});

test("outra empresa, outro NIF, outro ambiente ou série fechada: recusados", () => {
  assert.throws(() => nextAgtNumber(series, null, { ...ctx, tenantId: "outra" }), /não pertence/);
  assert.throws(() => nextAgtNumber(series, null, { ...ctx, taxRegistrationNumber: "5999999999" }), /não pertence/);
  for (const environment of ["production", "mock", "disabled"] as AgtEnvironment[]) {
    assert.throws(() => nextAgtNumber(series, null, { ...ctx, environment }), /ambiente/);
  }
  assert.throws(() => nextAgtNumber({ ...series, agtStatus: "F" }, null, ctx), /fechada/);
  assert.equal(nextAgtNumber({ ...series, agtStatus: "U" }, 1n, ctx).number, 2n);
});

test("resposta de solicitarSerie: só a forma documentada passa", () => {
  const body = { seriesFEResult: { seriesCode: "TESTFT2026", authorizedQuantity: 100, firstDocumentNo: 1, lastDocumentNo: 100 } };
  assert.deepEqual(parseSeriesFEResult(body), { seriesCode: "TESTFT2026", authorizedQuantity: 100n, firstDocumentNo: 1n, lastDocumentNo: 100n });
  assert.equal(parseSeriesFEResult({ seriesFEResult: { ...body.seriesFEResult, lastDocumentNo: "100" } }).lastDocumentNo, 100n);
  for (const bad of [
    null,
    {},
    { seriesFEResult: { ...body.seriesFEResult, seriesCode: "AB" } },
    { seriesFEResult: { ...body.seriesFEResult, firstDocumentNo: "001" } },
    { seriesFEResult: { ...body.seriesFEResult, firstDocumentNo: 0 } },
    { seriesFEResult: { ...body.seriesFEResult, lastDocumentNo: 1.5 } },
    { seriesFEResult: { ...body.seriesFEResult, authorizedQuantity: undefined } },
    { seriesFEResult: { ...body.seriesFEResult, firstDocumentNo: 50, lastDocumentNo: 10 } },
  ]) {
    assert.throws(() => parseSeriesFEResult(bad), SeriesResultError, JSON.stringify(bad));
  }
});

// Nenhum caso de uso fala com a rede: o fetch global é trocado por um espião que falha se for chamado.
let calls = 0;
const realFetch = globalThis.fetch;
beforeEach(() => {
  calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("rede proibida nos testes");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const configFor = (environment: AgtEnvironment): AgtConfig => ({ ...loadAgtConfig({}), environment });
const input: RequestSeriesInput = {
  tenantId: "empresa-teste",
  requestedBy: "user-teste",
  taxRegistrationNumber: "5000000000",
  seriesYear: 2026,
  documentType: "FT",
  establishmentNumber: "SEDE",
  contingency: false,
};
const pendingIds = (e: unknown) => (e instanceof AgtPendingConfirmationError ? [...e.pendingIds] : null);

test("AGT desligada (por omissão): pedir, listar e alargar séries recusam com «desligada» e nada sai", async () => {
  const config = loadAgtConfig({});
  assert.equal(config.environment, "disabled");
  await assert.rejects(requestSeries({ config, today: "2026-12-04" }, input), (e: unknown) => e instanceof AgtDisabledError && /desligada/.test((e as Error).message));
  // Mesmo com dados inválidos, a primeira recusa é a de desligada: nada mais é avaliado.
  await assert.rejects(requestSeries({ config, today: "2026-12-04" }, { ...input, seriesYear: 1999, documentType: "PP" }), AgtDisabledError);
  await assert.rejects(listSeries({ config }, { tenantId: "empresa-teste", establishmentNumber: "SEDE" }), AgtDisabledError);
  await assert.rejects(extendSeries({ config }, { tenantId: "empresa-teste", seriesId: series.id }), AgtDisabledError);
  assert.equal(calls, 0);
});

test("modo mock: nunca produz séries", async () => {
  const config = configFor("mock");
  await assert.rejects(requestSeries({ config, today: "2026-12-04" }, input), AgtMockRefusedError);
  await assert.rejects(listSeries({ config }, { tenantId: "empresa-teste", establishmentNumber: "SEDE" }), AgtMockRefusedError);
  await assert.rejects(extendSeries({ config }, { tenantId: "empresa-teste", seriesId: series.id }), AgtMockRefusedError);
  assert.equal(calls, 0);
});

test("homologação e produção: recusam citando as pendências, sem chamar a rede", async () => {
  const homologation = configFor("homologation");
  const production = configFor("production");
  await assert.rejects(requestSeries({ config: homologation, today: "2026-12-04" }, input), (e: unknown) => {
    assert.deepEqual(pendingIds(e), ["P-AGT-03", "P-AGT-05", "P-AGT-09"]);
    return true;
  });
  await assert.rejects(requestSeries({ config: production, today: "2026-12-04" }, input), (e: unknown) => {
    assert.deepEqual(pendingIds(e), ["P-AGT-03", "P-AGT-09"]);
    return true;
  });
  await assert.rejects(listSeries({ config: homologation }, { tenantId: "empresa-teste", establishmentNumber: "SEDE" }), (e: unknown) => {
    assert.deepEqual(pendingIds(e), ["P-AGT-09", "P-AGT-12"]);
    return true;
  });
  for (const config of [homologation, production]) {
    await assert.rejects(extendSeries({ config }, { tenantId: "empresa-teste", seriesId: series.id }), (e: unknown) => {
      assert.deepEqual(pendingIds(e), ["P-AGT-18"]);
      return true;
    });
  }
  assert.equal(calls, 0);
});

test("pedido de série: ano (até 15 de Dezembro só o ano do sistema) e tipo validados antes das pendências", async () => {
  const config = configFor("homologation");
  await assert.rejects(requestSeries({ config, today: "2026-12-04" }, { ...input, seriesYear: 2027 }), SeriesUsageError);
  await assert.rejects(requestSeries({ config, today: "2026-12-16" }, { ...input, seriesYear: 2027 }), AgtPendingConfirmationError);
  await assert.rejects(requestSeries({ config, today: "2026-12-04" }, { ...input, documentType: "PP" }), SeriesUsageError);
  await assert.rejects(requestSeries({ config, today: "2026-12-04" }, { ...input, establishmentNumber: " " }), SeriesUsageError);
  assert.equal(calls, 0);
});
