// «Informação fiscal» do detalhe do documento (F9): o que se mostra e o que nunca passa para o browser.
// Puro, sem base nem rede. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FISCAL_INFO_MAX_EVENTS, buildFiscalInfo, officialErrors, type FiscalInfoRows } from "../../src/modules/agt/submission/fiscal-info.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 10, minute));
const doc = (agtState: string | null, agtDocumentNo: string | null = "FT TESTFT1/7") => ({ agtState, agtDocumentNo, environment: "homologation" });

test("sem número da AGT, a secção não aparece", () => {
  assert.equal(buildFiscalInfo({ document: doc(null, null), submissions: [] }), null);
  assert.equal(buildFiscalInfo({ document: doc("draft"), submissions: [] }), null);
  assert.equal(buildFiscalInfo({ document: doc("qualquer"), submissions: [] }), null);
  assert.equal(buildFiscalInfo({ document: doc("validated", null), submissions: [] }), null);
});

test("à espera do envio: diz a verdade, sem pedidos nem histórico", () => {
  const info = buildFiscalInfo({ document: doc("issued_pending_submission"), submissions: [] })!;
  assert.equal(info.stateLabel, "A aguardar submissão");
  assert.equal(info.explanation, "Ainda não foi enviado à AGT.");
  assert.equal(info.environment, "homologation");
  assert.deepEqual(info.submissions, []);
  assert.deepEqual(info.events, []);
});

test("rejeitado: pedidos do mais recente para o mais antigo, erros oficiais intactos e histórico resumido", () => {
  const rows: FiscalInfoRows = {
    document: doc("rejected"),
    submissions: [
      {
        createdAt: at(0),
        status: "cancelled",
        requestId: "202600000000100",
        documentStatus: null,
        errors: null,
        events: [{ service: "registarFactura", outcome: "ok", httpStatus: 200, createdAt: at(0) }],
      },
      {
        createdAt: at(5),
        status: "done",
        requestId: "202600000000101",
        documentStatus: "I",
        errors: [
          { code: "E12", description: "lineNumber", documentNo: "FT TESTFT1/7", raw: { errorCode: "E12", segredo: "x" } },
          { code: 12, description: "código que não é texto: fica de fora" },
          "lixo",
        ],
        events: [
          { service: "registarFactura", outcome: "timeout", httpStatus: null, createdAt: at(5) },
          { service: "registarFactura", outcome: "ok", httpStatus: 200, createdAt: at(6) },
          { service: "obterEstado", outcome: "agt_error", httpStatus: 429, createdAt: at(8) },
          { service: "obterEstado", outcome: "ok", httpStatus: 200, createdAt: at(10) },
        ],
      },
    ],
  };
  const info = buildFiscalInfo(rows)!;
  assert.equal(info.stateLabel, "Rejeitado");
  assert.match(info.explanation, /não volta a ser usado/);
  assert.deepEqual(
    info.submissions.map((s) => [s.requestId, s.statusLabel, s.result]),
    [
      ["202600000000101", "Resultado recebido", "I"],
      ["202600000000100", "Cancelado pela AGT", null],
    ],
  );
  assert.deepEqual(info.submissions[0].errors, [{ code: "E12", description: "lineNumber" }]);
  assert.deepEqual(
    info.events.map((e) => e.label),
    ["Estado consultado na AGT", "A AGT pediu para esperar", "Enviado à AGT", "Sem resposta da AGT; tenta-se de novo", "Enviado à AGT"],
  );
  assert.equal(info.events[0].at, at(10).toISOString());
});

test("nunca passa o corpo assinado, as assinaturas nem as respostas em bruto", () => {
  // Linhas com colunas a mais, como se alguém as pedisse à base por engano.
  const rows = {
    document: { ...doc("validated"), requestBody: { jwsSignature: "JWS-SEGREDO" } },
    submissions: [
      {
        createdAt: at(0),
        status: "done",
        requestId: "202600000000102",
        documentStatus: "V",
        errors: [{ code: "W1", description: "aviso", raw: { jwsDocumentSignature: "JWS-SEGREDO" } }],
        requestBody: { jwsSignature: "JWS-SEGREDO" },
        events: [{ service: "obterEstado", outcome: "ok", httpStatus: 200, createdAt: at(1), requestBody: "JWS-SEGREDO", responseBody: { x: "JWS-SEGREDO" } }],
      },
    ],
  } as unknown as FiscalInfoRows;
  const info = buildFiscalInfo(rows)!;
  assert.equal(info.stateLabel, "Validado pela AGT");
  assert.equal(JSON.stringify(info).includes("JWS-SEGREDO"), false);
  assert.deepEqual(Object.keys(info.submissions[0]).sort(), ["at", "errors", "requestId", "result", "statusLabel"]);
  assert.deepEqual(Object.keys(info.events[0]).sort(), ["at", "label"]);
});

test("o histórico mostra no máximo as últimas trocas", () => {
  const events = Array.from({ length: FISCAL_INFO_MAX_EVENTS + 7 }, (_, i) => ({ service: "obterEstado", outcome: "ok", httpStatus: 200, createdAt: at(i) }));
  const info = buildFiscalInfo({
    document: doc("pending_validation"),
    submissions: [{ createdAt: at(0), status: "to_poll", requestId: "202600000000103", documentStatus: null, errors: null, events }],
  })!;
  assert.equal(info.events.length, FISCAL_INFO_MAX_EVENTS);
  assert.equal(info.events[0].at, at(FISCAL_INFO_MAX_EVENTS + 6).toISOString());
  assert.equal(info.submissions[0].statusLabel, "Recebido pela AGT, à espera do resultado");
});

test("erros oficiais: só código e descrição em texto", () => {
  assert.deepEqual(officialErrors(null), []);
  assert.deepEqual(officialErrors({ code: "E1" }), []);
  assert.deepEqual(officialErrors([{ code: " E46 ", description: "Documento rejeitado" }, { code: "" }, { code: "E9" }]), [
    { code: "E46", description: "Documento rejeitado" },
    { code: "E9", description: "" },
  ]);
});

test("F8: consulta com P mostra a penalização e entra no histórico", () => {
  const info = buildFiscalInfo({
    document: doc("validated"),
    submissions: [],
    checks: [
      { createdAt: at(1), decision: "unknown", validationStatus: null },
      { createdAt: at(5), decision: "validated", validationStatus: "P" },
    ],
  })!;
  assert.equal(info.penalty, true);
  assert.equal(info.needsReview, false);
  assert.match(info.explanation, /penalização/);
  assert.deepEqual(info.events.map((e) => e.label), ["Consultado na AGT: válido com penalização", "Consultado na AGT: documento desconhecido"]);
});

test("F8: E93 num documento à espera pede revisão; num validado ou rejeitado não", () => {
  const checks = [{ createdAt: at(2), decision: "unknown", validationStatus: null }];
  const waiting = buildFiscalInfo({ document: doc("submitted"), submissions: [], checks })!;
  assert.equal(waiting.needsReview, true);
  assert.match(waiting.explanation, /rever o caso/);
  assert.equal(buildFiscalInfo({ document: doc("rejected"), submissions: [], checks })!.needsReview, false);
  assert.equal(buildFiscalInfo({ document: doc("validated"), submissions: [], checks })!.penalty, false);
  const retried = buildFiscalInfo({ document: doc("submitted"), submissions: [], checks: [{ createdAt: at(3), decision: "retry", validationStatus: null }] })!;
  assert.equal(retried.needsReview, false, "sem resposta não é motivo de revisão");
});

test("F8: o botão só aparece a quem pode consultar", () => {
  assert.equal(buildFiscalInfo({ document: doc("submitted"), submissions: [] })!.canConsult, false);
  assert.equal(buildFiscalInfo({ document: doc("submitted"), submissions: [], mayConsult: true })!.canConsult, true);
});
