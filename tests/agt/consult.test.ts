// Decisão depois de um consultarFactura (F8). Puro, sem base nem rede. npm test.
// As respostas têm a forma da documentação AGT-FE v2 «Consultar Factura»; nenhuma veio da AGT.
import { test } from "node:test";
import assert from "node:assert/strict";
import { interpretResponse } from "../../src/modules/agt/http/client.ts";
import { CONSULT_DECISIONS, decideAfterConsult, promotionSteps } from "../../src/modules/agt/submission/consult.ts";

const NO = "FT TESTFT1/7";
const http = (status: number, body: unknown) => interpretResponse(status, body);

test("V e P validam; o P vem como penalização e a aceitação do adquirente é lida se vier", () => {
  assert.deepEqual(decideAfterConsult(http(200, { documentNo: NO, validationStatus: "V", customerAcceptance: "N" }), NO), {
    kind: "validated",
    validationStatus: "V",
    customerAcceptance: "N",
  });
  assert.deepEqual(decideAfterConsult(http(200, { statusFEResult: { documentNo: NO, validationStatus: "P" } }), NO), {
    kind: "validated",
    validationStatus: "P",
    customerAcceptance: null,
  });
  assert.equal(decideAfterConsult(http(200, { statusResult: { validationStatus: "V", customerAcceptance: "X" } }), NO).kind, "validated");
});

test("E93 (desconhecido) nunca valida, venha num 400 ou num 200 com errorList", () => {
  const e93 = { errorList: [{ idError: "E93", descriptionError: `Documento desconhecido (${NO})` }] };
  const a = decideAfterConsult(http(400, e93), NO);
  assert.equal(a.kind, "unknown");
  assert.equal(a.kind === "unknown" && a.errors[0].description, `Documento desconhecido (${NO})`);
  assert.equal(decideAfterConsult(http(200, { documentNo: "", ...e93 }), NO).kind, "unknown");
  assert.equal(decideAfterConsult(http(400, { errorEntry: { errorCode: "E93", errorDescription: "documento desconhecido" } }), NO).kind, "unknown");
});

test("sem V ou P, outro documento ou corpo vazio: fica por rever", () => {
  assert.deepEqual(decideAfterConsult(http(200, { documentNo: NO, documents: [{}] }), NO), {
    kind: "unexpected",
    reason: "resposta sem estado de validação (V ou P)",
  });
  assert.equal(decideAfterConsult(http(200, { documentNo: "FT OUTRA/1", validationStatus: "V" }), NO).kind, "unexpected");
  assert.equal(decideAfterConsult(http(200, null), NO).kind, "unexpected");
  assert.equal(decideAfterConsult(http(200, { validationStatus: "I" }), NO).kind, "unexpected");
});

test("abrandar, rede e servidor: tenta noutra volta", () => {
  assert.equal(decideAfterConsult(http(429, { errorEntry: { errorCode: "E98", errorDescription: "demasiadas" } }), NO).kind, "retry");
  assert.equal(decideAfterConsult(http(422, { errorEntry: { errorCode: "E97", errorDescription: "x" } }), NO).kind, "retry");
  assert.equal(decideAfterConsult(http(503, null), NO).kind, "retry");
  assert.equal(decideAfterConsult(http(404, null), NO).kind, "retry");
  assert.equal(decideAfterConsult({ kind: "network_error", message: "x" }, NO).kind, "retry");
  assert.equal(decideAfterConsult({ kind: "timeout" }, NO).kind, "retry");
});

test("NIF diferente, assinaturas e credenciais: erro de configuração", () => {
  for (const code of ["E94", "E08", "E39", "E40"]) {
    assert.equal(decideAfterConsult(http(422, { errorEntry: { errorCode: code, errorDescription: "x" } }), NO).kind, "config_error", code);
  }
  assert.equal(decideAfterConsult(http(401, null), NO).kind, "config_error");
  assert.equal(decideAfterConsult(http(403, null), NO).kind, "config_error");
});

test("só os estados à espera sobem a validado, pelos passos da máquina de estados", () => {
  assert.deepEqual(promotionSteps("issued_pending_submission"), ["submitted", "validated"]);
  assert.deepEqual(promotionSteps("submitted"), ["validated"]);
  assert.deepEqual(promotionSteps("pending_validation"), ["validated"]);
  for (const s of ["validated", "rejected", "correction_required", "cancelled", "draft", null]) assert.equal(promotionSteps(s), null, String(s));
});

test("as decisões batem com a lista da base (agt_document_check_decision_check)", () => {
  assert.deepEqual([...CONSULT_DECISIONS], ["validated", "unknown", "unexpected", "retry", "config_error"]);
});
