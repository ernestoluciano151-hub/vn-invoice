// Testes de estados, polling, séries, erros, configuração e mapeamento.
// Todos os dados são fictícios (NIF "000000000", séries "TESTE…").
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  AGT_HOSTS,
  AgtConfigError,
  SIGNATURE_PAYLOAD_UNCONFIRMED,
  assertServiceAllowed,
  loadAgtConfig,
  redactConfig,
} from "../../src/modules/agt/config/environments.ts";
import {
  assertTransition,
  canTransition,
  correctionFields,
  reachableStates,
  interpretResultCode,
  stateFromDocumentStatus,
} from "../../src/modules/agt/submission/state-machine.ts";
import { DEFAULT_POLLING_POLICY, nextPoll } from "../../src/modules/agt/polling/backoff.ts";
import { allowedSeriesYears, assertNumberUsable, type AuthorizedSeries } from "../../src/modules/agt/series/series-policy.ts";
import { extractErrors, userFacingMessage } from "../../src/modules/agt/errors/agt-errors.ts";
import { basicAuthHeader, interpretResponse } from "../../src/modules/agt/http/client.ts";
import { buildDocumentNo, qrConsultationUrl } from "../../src/modules/agt/mapping/document-number.ts";
import { toAgtDocumentType, usesPaymentReceipt } from "../../src/modules/agt/mapping/document-types.ts";
import {
  AgtMappingError,
  mapDocument,
  toJsonNumber,
  type IssuedDocumentForAgt,
} from "../../src/modules/agt/mapping/register-invoice.ts";
import { buildRegisterInvoiceRequest, buildStatusRequest } from "../../src/modules/agt/submission/request-builder.ts";
import { SigningKey, verifyJws } from "../../src/modules/agt/signing/jws.ts";
import { base64UrlDecode } from "../../src/modules/agt/signing/base64url.ts";
import { InMemoryTaxpayerKeyProvider, KeyNotConfiguredError } from "../../src/modules/agt/keys/key-provider.ts";

// ---------- Configuração ----------
test("config: desactivado por omissão", () => {
  const c = loadAgtConfig({});
  assert.equal(c.environment, "disabled");
  assert.throws(() => assertServiceAllowed(c, "obterEstado"), AgtConfigError);
});

test("config: produção exige autorização explícita", () => {
  const base = {
    AGT_ENVIRONMENT: "production",
    AGT_USERNAME: "u",
    AGT_PASSWORD: "p",
    AGT_SOFTWARE_VALIDATION_NUMBER: "TEST",
    AGT_SOFTWARE_PRIVATE_KEY_PATH: "/run/secrets/x",
    AGT_SIGNATURE_VERSION: "1",
  };
  assert.throws(() => loadAgtConfig(base), AgtConfigError);
  assert.throws(() => loadAgtConfig({ ...base, AGT_ALLOW_PRODUCTION: "true" }), AgtConfigError);
  const c = loadAgtConfig({ ...base, AGT_ALLOW_PRODUCTION: "true", NODE_ENV: "production" });
  assert.equal(c.baseUrl, AGT_HOSTS.production);
  // Serviços com payload de assinatura não confirmado ficam bloqueados em produção.
  assert.throws(() => assertServiceAllowed(c, "registarFactura"), /P-AGT-03/);
  assert.throws(() => assertServiceAllowed(c, "validarDocumento"), /P-AGT-03/);
  assert.doesNotThrow(() => assertServiceAllowed(c, "obterEstado"));
});

test("config: signatureVersion obrigatório e inteiro fora de mock", () => {
  const base = {
    AGT_ENVIRONMENT: "homologation",
    AGT_USERNAME: "u",
    AGT_PASSWORD: "p",
    AGT_SOFTWARE_VALIDATION_NUMBER: "T",
    AGT_SOFTWARE_PRIVATE_KEY_PATH: "/k",
  };
  assert.throws(() => loadAgtConfig(base), /AGT_SIGNATURE_VERSION/);
  assert.throws(() => loadAgtConfig({ ...base, AGT_SIGNATURE_VERSION: "abc" }), /inteiro/);
  assert.throws(() => loadAgtConfig({ ...base, AGT_SIGNATURE_VERSION: "0" }), /inteiro/);
  assert.equal(loadAgtConfig({ ...base, AGT_SIGNATURE_VERSION: "2" }).software.signatureVersion, 2);
});

test("config: homologação não pode apontar para o servidor de produção", () => {
  assert.throws(
    () =>
      loadAgtConfig({
        AGT_ENVIRONMENT: "homologation",
        AGT_BASE_URL: AGT_HOSTS.production,
        AGT_USERNAME: "u",
        AGT_PASSWORD: "p",
        AGT_SOFTWARE_VALIDATION_NUMBER: "T",
        AGT_SOFTWARE_PRIVATE_KEY_PATH: "/k",
        AGT_SIGNATURE_VERSION: "1",
      }),
    /produção/,
  );
});

test("config: segredos ocultados no diagnóstico", () => {
  const c = loadAgtConfig({
    AGT_ENVIRONMENT: "homologation",
    AGT_USERNAME: "utilizador",
    AGT_PASSWORD: "segredo",
    AGT_SOFTWARE_VALIDATION_NUMBER: "T",
    AGT_SOFTWARE_PRIVATE_KEY_PATH: "/run/secrets/k",
    AGT_SIGNATURE_VERSION: "1",
  });
  const s = JSON.stringify(redactConfig(c));
  assert.ok(!s.includes("segredo") && !s.includes("utilizador") && !s.includes("/run/secrets"));
});

test("http: Basic Auth conforme exemplo oficial", () => {
  assert.equal(basicAuthHeader("cliente123", "s3nh@F0rte!"), "Basic Y2xpZW50ZTEyMzpzM25oQEYwcnRlIQ==");
});

// ---------- Estados ----------
test("estados: validado só a partir de documentStatus V", () => {
  assert.equal(stateFromDocumentStatus("V"), "validated");
  assert.equal(stateFromDocumentStatus("I"), "rejected");
  assert.equal(stateFromDocumentStatus("X"), null);
  assert.equal(canTransition("issued_pending_submission", "validated"), false);
});

test("estados: rejeitado é terminal — nenhum caminho volta a submeter o mesmo número (E46)", () => {
  const reach = reachableStates("rejected");
  for (const s of ["issued_pending_submission", "submitted", "pending_validation", "validated", "correction_required"] as const) {
    assert.equal(reach.has(s), false, `rejected não pode alcançar ${s}`);
  }
  // Recusa na recepção (sem registo) continua corrigível.
  assert.ok(reachableStates("correction_required").has("submitted"));
  assert.equal(canTransition("rejected", "issued_pending_submission"), false);
  assert.equal(canTransition("rejected", "submitted"), false);
  assert.throws(() => assertTransition("rejected", "submitted"));
  assert.deepEqual(correctionFields("FT TESTE25/7"), { documentStatus: "C", rejectedDocumentNo: "FT TESTE25/7" });
});

test("estados: resultCode oficial (aceita integer e string)", () => {
  assert.deepEqual(interpretResultCode(0), { kind: "final", resultCode: 0 });
  assert.deepEqual(interpretResultCode("2"), { kind: "final", resultCode: 2 });
  assert.equal(interpretResultCode(8).kind, "retry_later");
  assert.equal(interpretResultCode(7).kind, "retry_later");
  assert.equal(interpretResultCode(9).kind, "cancelled");
  assert.equal(interpretResultCode(5).kind, "unknown");
});

// ---------- Polling ----------
test("polling: backoff exponencial limitado", () => {
  const fixed = () => 0.5; // jitter neutro
  const d0 = nextPoll(0, "in_progress", DEFAULT_POLLING_POLICY, fixed);
  const d1 = nextPoll(1, "in_progress", DEFAULT_POLLING_POLICY, fixed);
  assert.equal(d0.action === "schedule" && d0.delayMs, 60_000);
  assert.equal(d1.action === "schedule" && d1.delayMs, 120_000);
  const d10 = nextPoll(10, "in_progress", DEFAULT_POLLING_POLICY, fixed);
  assert.equal(d10.action === "schedule" && d10.delayMs, 30 * 60_000);
});

test("polling: abranda quando a AGT indica pedido prematuro", () => {
  const fixed = () => 0.5;
  const a = nextPoll(1, "in_progress", DEFAULT_POLLING_POLICY, fixed);
  const b = nextPoll(1, "throttled", DEFAULT_POLLING_POLICY, fixed);
  assert.ok(a.action === "schedule" && b.action === "schedule" && b.delayMs > a.delayMs);
});

test("polling: desiste após o limite e pede reconciliação", () => {
  const d = nextPoll(DEFAULT_POLLING_POLICY.maxAttempts, "in_progress");
  assert.equal(d.action, "give_up");
});

// ---------- Séries ----------
test("séries: janela do ano (15 de Dezembro)", () => {
  assert.deepEqual(allowedSeriesYears("2026-06-01"), [2026]);
  assert.deepEqual(allowedSeriesYears("2026-12-15"), [2026]);
  assert.deepEqual(allowedSeriesYears("2026-12-16"), [2026, 2027]);
});

const series: AuthorizedSeries = {
  tenantId: "t1",
  taxRegistrationNumber: "000000001",
  seriesCode: "TESTE26",
  documentType: "FT",
  seriesYear: 2026,
  establishmentNumber: "SEDE",
  contingency: false,
  firstDocumentNo: 1n,
  lastDocumentNo: 100n,
};
const ctx = { tenantId: "t1", taxRegistrationNumber: "000000001", documentType: "FT", documentDate: "2026-10-29" };

test("séries: só dentro do intervalo autorizado e da empresa titular", () => {
  assert.doesNotThrow(() => assertNumberUsable(series, ctx, 1n));
  assert.throws(() => assertNumberUsable(series, ctx, 101n), /intervalo/);
  assert.throws(() => assertNumberUsable(series, { ...ctx, tenantId: "t2" }, 1n), /não pertence/);
  assert.throws(() => assertNumberUsable(series, { ...ctx, documentType: "FR" }, 1n), /E37/);
  assert.throws(() => assertNumberUsable(series, { ...ctx, documentDate: "2027-01-01" }, 1n), /E38/);
});

// ---------- Erros ----------
test("erros: normaliza os dois formatos sem perder a descrição oficial", () => {
  const a = extractErrors({ errorList: [{ idError: "E46", descriptionError: "Texto oficial A", documentNo: "FT X/1" }] });
  assert.equal(a[0].code, "E46");
  assert.equal(a[0].description, "Texto oficial A");
  assert.equal(a[0].documentNo, "FT X/1");
  assert.equal(a[0].category, "document");

  const b = extractErrors({ errorEntry: { errorCode: "E98", errorDescription: "Texto oficial B" } });
  assert.equal(b[0].retryable, true);
  assert.equal(userFacingMessage(b[0]), "E98 — Texto oficial B");

  assert.deepEqual(extractErrors({ errorList: [""] }), []); // exemplo de sucesso da doc.
});

test("erros: E96 é estrutura em 400 e transitório só em 422 (obterEstado)", () => {
  const e400 = extractErrors({ errorEntry: { errorCode: "E96", errorDescription: "estrutura" } }, 400)[0];
  assert.equal(e400.retryable, false);
  assert.equal(e400.category, "structure");
  const e422 = extractErrors({ errorEntry: { errorCode: "E96", errorDescription: "em processamento" } }, 422)[0];
  assert.equal(e422.retryable, true);
  assert.equal(e422.category, "processing");
});

test("http: 4xx é erro AGT com lista normalizada; 2xx é ok", () => {
  const r = interpretResponse(429, { errorEntry: { errorCode: "E98", errorDescription: "x" } });
  assert.equal(r.kind, "agt_error");
  assert.equal(interpretResponse(200, { requestID: "1" }).kind, "ok");
});

// ---------- Mapeamento ----------
test("mapeamento: tipos internos → códigos AGT; proforma não é comunicada", () => {
  assert.equal(toAgtDocumentType("invoice"), "FT");
  assert.equal(toAgtDocumentType("invoice_receipt"), "FR");
  assert.equal(toAgtDocumentType("credit_note"), "NC");
  assert.equal(toAgtDocumentType("proforma"), null);
});

test("mapeamento: documentNo e URL do QR", () => {
  assert.equal(buildDocumentNo("FT", "FT6325S2C", 10006), "FT FT6325S2C/10006");
  assert.throws(() => buildDocumentNo("FT", "A", 1));
  assert.equal(
    qrConsultationUrl("000000000", "FT FT6325S2C/10006"),
    "https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=000000000&document=FT%20FT6325S2C/10006",
  );
});

test("mapeamento: números JSON exactos", () => {
  assert.equal(toJsonNumber("570.00", 2), 570);
  assert.equal(toJsonNumber("16.50", 2), 16.5);
  assert.throws(() => toJsonNumber("1.005", 2), AgtMappingError);
  assert.throws(() => toJsonNumber("12345678901234567.89"), AgtMappingError);
  assert.throws(() => toJsonNumber("-5"), AgtMappingError);
  assert.equal(toJsonNumber("007.50"), 7.5);
});

const demoDoc = (over: Partial<IssuedDocumentForAgt> = {}): IssuedDocumentForAgt => ({
  documentNo: "FT TESTE26/1",
  documentStatus: "N",
  documentDate: "2026-10-29",
  documentType: "FT",
  systemEntryDate: "2026-10-29T10:00:00Z",
  customerTaxID: null,
  customerCountry: "AO",
  companyName: "Cliente de Teste",
  lines: [
    {
      lineNumber: 1,
      operationType: "SG",
      productCode: "TESTE-1",
      productDescription: "Serviço de teste",
      quantity: "2",
      unitOfMeasure: "UN",
      unitPriceBase: "250",
      unitPrice: "250",
      netAmount: "500.00",
      settlementAmount: "0.00",
      // Taxa fictícia de teste; não representa configuração fiscal real.
      taxes: [{ taxType: "IVA", taxCountryRegion: "AO", taxCode: "NOR", taxPercentage: "10", taxContribution: "50.00" }],
    },
  ],
  totals: { taxPayable: "50.00", netTotal: "500.00", grossTotal: "550.00" },
  ...over,
});

test("mapeamento: comprador doméstico sem NIF → 999999999; creditAmount em FT", () => {
  const m = mapDocument(demoDoc());
  assert.equal(m.customerTaxID, "999999999");
  assert.equal(m.lines[0].creditAmount, 500);
  assert.equal("debitAmount" in m.lines[0], false);
  assert.equal("currency" in m.documentTotals, false);
});

test("mapeamento: validações de estrutura", () => {
  assert.throws(() => mapDocument(demoDoc({ documentStatus: "C" })), /rejectedDocumentNo/);
  assert.throws(() => mapDocument(demoDoc({ customerCountry: "PT" })), /estrangeiro/);
  const bad = demoDoc();
  bad.lines[0].lineNumber = 2;
  assert.throws(() => mapDocument(bad), /E12/);
  assert.throws(() => mapDocument(demoDoc({ documentType: "NC" })), /E13/);
  assert.throws(() => mapDocument(demoDoc({ documentType: "GF" })), /operationDate/);
  const gf = demoDoc({ documentType: "GF" });
  gf.lines[0].operationDate = "2026-10-01";
  assert.equal(mapDocument(gf).lines[0].operationDate, "2026-10-01");
});

// ---------- Pedidos assinados ----------
const soft = generateKeyPairSync("rsa", { modulusLength: 2048 });
const tax = generateKeyPairSync("rsa", { modulusLength: 2048 });
const signingCtx = {
  config: loadAgtConfig({ AGT_ENVIRONMENT: "mock", AGT_SOFTWARE_VALIDATION_NUMBER: "TEST-0" }),
  softwareKey: SigningKey.fromKeyObject(soft.privateKey, "soft"),
  taxpayerKey: SigningKey.fromKeyObject(tax.privateKey, "tax"),
  taxRegistrationNumber: "000000001",
  now: () => new Date("2026-10-29T10:00:00Z"),
  uuid: () => "550e8400-e29b-41d4-a716-446655440000",
};

test("pedido de registo: três assinaturas verificáveis com as chaves certas", () => {
  const req = buildRegisterInvoiceRequest([demoDoc()], signingCtx);
  assert.equal(req.numberOfEntries, 1);
  assert.equal(verifyJws(req.softwareInfo.jwsSoftwareSignature, soft.publicKey).valid, true);
  assert.equal(verifyJws(req.softwareInfo.jwsSoftwareSignature, tax.publicKey).valid, false);
  assert.equal(verifyJws(req.documents[0].jwsDocumentSignature, tax.publicKey).valid, true);
  assert.equal(verifyJws(req.jwsSignature, tax.publicKey).valid, true);

  const docPayload = JSON.parse(base64UrlDecode(req.documents[0].jwsDocumentSignature.split(".")[1]).toString());
  assert.deepEqual(docPayload.documentTotals, { taxPayable: 50, netTotal: 500, grossTotal: 550 });
  assert.equal(docPayload.customerTaxID, "999999999");
});

test("pedido de registo: máximo de 30 documentos", () => {
  assert.throws(() => buildRegisterInvoiceRequest(Array.from({ length: 31 }, () => demoDoc()), signingCtx), /30/);
  assert.throws(() => buildRegisterInvoiceRequest([], signingCtx));
});

test("pedido de estado: jwsSignature sobre NIF + requestID", () => {
  const req = buildStatusRequest("202600000000001", signingCtx);
  const v = verifyJws(req.jwsSignature, tax.publicKey);
  assert.ok(v.valid);
  if (v.valid) assert.deepEqual(v.payload, { taxRegistrationNumber: "000000001", requestID: "202600000000001" });
});

// ---------- Isolamento de chaves ----------
test("isolamento: uma empresa não obtém a chave de outra nem assina outro NIF", async () => {
  const p = new InMemoryTaxpayerKeyProvider();
  p.register("t1", "000000001", signingCtx.taxpayerKey);
  assert.ok(await p.getTaxpayerKey("t1", "000000001"));
  await assert.rejects(p.getTaxpayerKey("t2", "000000001"), KeyNotConfiguredError);
  await assert.rejects(p.getTaxpayerKey("t1", "000000002"), KeyNotConfiguredError);
});

test("v2: RC deixa de usar paymentReceipt; AR e RG continuam", () => {
  assert.equal(usesPaymentReceipt("RC"), false);
  assert.equal(usesPaymentReceipt("AR"), true);
  assert.equal(usesPaymentReceipt("RG"), true);
  assert.equal(usesPaymentReceipt("FR"), false);
});

test("v2: assinaturas confirmadas e por confirmar (bloqueadas em produção)", () => {
  assert.equal(SIGNATURE_PAYLOAD_UNCONFIRMED.has("listarSeries"), false);
  assert.equal(SIGNATURE_PAYLOAD_UNCONFIRMED.has("listarFacturas"), true);
  for (const s of ["registarFactura", "solicitarSerie", "validarDocumento"] as const) {
    assert.equal(SIGNATURE_PAYLOAD_UNCONFIRMED.has(s), true);
  }
});
