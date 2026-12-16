// Decisões da tarefa de submissão à AGT (puro): o que fazer depois de um envio e de uma consulta de estado.
// Respostas escritas à mão na forma da documentação AGT-FE («Registar Factura», «Consultar Estado»); nenhuma
// veio da AGT. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgtHttpResult } from "../../src/modules/agt/http/client.ts";
import { interpretResponse } from "../../src/modules/agt/http/client.ts";
import {
  decideAfterPoll,
  decideAfterSend,
  documentStateAfterFinal,
  readDocumentStatusList,
  readRequestId,
  refusalErrorsFor,
  storedErrors,
  SUBMISSION_TRANSITIONS,
  OPEN_SUBMISSION_STATUSES,
} from "../../src/modules/agt/submission/outcomes.ts";

const noJitter = () => 0.5; // jitter de ±20% centrado: factor 1
const http = (status: number, body: unknown): AgtHttpResult => interpretResponse(status, body);

test("transições do pedido: só para a frente, e os finais não saem", () => {
  assert.deepEqual(SUBMISSION_TRANSITIONS.to_send, ["to_poll", "refused", "gave_up"]);
  assert.deepEqual(SUBMISSION_TRANSITIONS.to_poll, ["done", "cancelled", "gave_up"]);
  for (const final of ["done", "refused", "cancelled", "gave_up"] as const) assert.deepEqual(SUBMISSION_TRANSITIONS[final], []);
  assert.deepEqual([...OPEN_SUBMISSION_STATUSES], ["to_send", "to_poll", "gave_up"]);
});

test("requestID: texto até 15 caracteres ou número inteiro; o resto não conta", () => {
  assert.equal(readRequestId({ requestID: "202600000000001" }), "202600000000001");
  assert.equal(readRequestId({ requestID: " 123 " }), "123");
  assert.equal(readRequestId({ requestID: 42 }), "42");
  assert.equal(readRequestId({ requestID: "1234567890123456" }), null);
  assert.equal(readRequestId({ requestID: "" }), null);
  assert.equal(readRequestId({}), null);
  assert.equal(readRequestId(null), null);
});

test("envio: 200 com requestID é recebido e a primeira consulta fica para 1 minuto depois", () => {
  const d = decideAfterSend(http(200, { requestID: "202600000000001" }), 1, undefined, noJitter);
  assert.deepEqual(d, { kind: "accepted", requestId: "202600000000001", firstPollInMs: 60_000 });
});

test("envio: um pedido repetido devolve o requestID original, mesmo com erro, e conta como recebido", () => {
  const d = decideAfterSend(http(400, { requestID: "202600000000001", errorList: [{ idError: "E09", descriptionError: "Duplicado" }] }), 2, undefined, noJitter);
  assert.equal(d.kind, "accepted");
});

test("envio: 400 ou 422 sem requestID é recusa na recepção, com os erros oficiais", () => {
  const d = decideAfterSend(
    http(400, { errorList: [{ idError: "E04", descriptionError: "numberOfEntries errado", documentNo: "FT TEST/1" }] }),
    1,
  );
  assert.equal(d.kind, "refused");
  assert.equal(d.kind === "refused" && d.errors[0].code, "E04");
  assert.equal(decideAfterSend(http(422, { errorList: [{ idError: "E95", descriptionError: "NIF emissor diferente" }] }), 1).kind, "refused");
});

test("envio: rede, tempo esgotado e 5xx repetem o MESMO pedido mais tarde", () => {
  for (const r of [
    { kind: "network_error", message: "ECONNRESET" },
    { kind: "timeout" },
    http(503, null),
    http(200, { semRequestId: true }),
  ] as AgtHttpResult[]) {
    const d = decideAfterSend(r, 1, undefined, noJitter);
    assert.equal(d.kind, "retry", JSON.stringify(r));
    assert.equal(d.kind === "retry" && d.delayMs, 120_000);
  }
});

test("envio: credenciais, caminho, assinatura e NIF errados param o pedido sem o abandonar nem recusar (15/12/2026)", () => {
  for (const r of [
    http(401, null),
    http(403, null),
    http(404, null),
    http(400, { errorList: [{ idError: "E08", descriptionError: "jwsSoftwareSignature" }] }),
    http(400, { errorList: [{ idError: "E39", descriptionError: "certificação" }] }),
    http(400, { errorList: [{ idError: "E40", descriptionError: "jwsSignature" }] }),
    http(422, { errorList: [{ idError: "E94", descriptionError: "NIF diferente" }] }),
  ]) {
    const d = decideAfterSend(r, 1, undefined, noJitter);
    assert.equal(d.kind, "paused", JSON.stringify(r));
    assert.equal(d.kind === "paused" && d.delayMs, 30 * 60_000, "de 30 em 30 minutos");
    // Nem com as tentativas esgotadas: a configuração corrige-se e o pedido sai.
    assert.equal(decideAfterSend(r, 99, undefined, noJitter).kind, "paused");
  }
  const d = decideAfterSend(http(400, { errorList: [{ idError: "E08", descriptionError: "x" }, { idError: "E04", descriptionError: "y" }] }), 1, undefined, noJitter);
  assert.equal(d.kind === "paused" && d.reason, "HTTP 400 (E08): configuração");
  assert.equal(decideAfterSend(http(429, { errorList: [{ idError: "E08", descriptionError: "x" }] }), 1, undefined, noJitter).kind, "retry", "abrandar vem primeiro");
});

test("envio: 429, E97 e E98 abrandam (o dobro do intervalo)", () => {
  for (const r of [http(429, null), http(400, { errorList: [{ idError: "E98", descriptionError: "Demasiadas" }] })]) {
    const d = decideAfterSend(r, 1, undefined, noJitter);
    assert.equal(d.kind, "retry");
    assert.equal(d.kind === "retry" && d.signal, "throttled");
    assert.equal(d.kind === "retry" && d.delayMs, 240_000);
  }
});

test("envio: esgotadas as 24 tentativas, desiste e deixa para a reconciliação", () => {
  const d = decideAfterSend({ kind: "timeout" }, 24, undefined, noJitter);
  assert.equal(d.kind, "give_up");
});

test("consulta: resultado final com documentStatusList, documento a documento", () => {
  const body = {
    requestID: "202600000000001",
    resultCode: 1,
    documentStatusList: [
      { documentNo: "FT TEST/1", documentStatus: "V" },
      { documentNo: "FT TEST/2", documentStatus: "I", errorList: [{ errorCode: "E12", errorDescription: "lineNumber" }] },
      { documentNo: "", documentStatus: "V" },
      "lixo",
    ],
  };
  const d = decideAfterPoll(http(200, body), 1);
  assert.equal(d.kind, "final");
  if (d.kind !== "final") return;
  assert.equal(d.resultCode, 1);
  assert.deepEqual(
    d.documents.map((x) => [x.documentNo, x.status, x.errors.map((e) => e.code)]),
    [
      ["FT TEST/1", "V", []],
      ["FT TEST/2", "I", ["E12"]],
    ],
  );
  assert.equal(decideAfterPoll(http(200, { resultCode: "0", documentStatusList: [] }), 1).kind, "final"); // I-09: texto
});

test("consulta: 8 e 422 E96 esperam; 7, E97, E98 e 429 esperam mais; a AGT disse que está em curso", () => {
  const cases: [AgtHttpResult, string, number][] = [
    [http(200, { resultCode: 8 }), "in_progress", 120_000],
    [http(422, { errorList: [{ errorCode: "E96", errorDescription: "em processamento" }] }), "in_progress", 120_000],
    [http(200, { resultCode: 7 }), "throttled", 240_000],
    [http(422, { errorList: [{ errorCode: "E97", errorDescription: "prematura" }] }), "throttled", 240_000],
    [http(429, { errorList: [{ errorCode: "E98", errorDescription: "demasiadas" }] }), "throttled", 240_000],
  ];
  for (const [r, signal, delay] of cases) {
    const d = decideAfterPoll(r, 1, undefined, noJitter);
    assert.equal(d.kind, "retry");
    if (d.kind !== "retry") continue;
    assert.equal(d.signal, signal);
    assert.equal(d.delayMs, delay);
    assert.equal(d.agtSaysPending, true);
  }
});

test("consulta: rede, 5xx e resultCode desconhecido tentam outra vez sem dizer que a AGT está a processar", () => {
  for (const r of [{ kind: "network_error", message: "x" }, http(500, null), http(200, { resultCode: 5 })] as AgtHttpResult[]) {
    const d = decideAfterPoll(r, 1, undefined, noJitter);
    assert.equal(d.kind, "retry");
    assert.equal(d.kind === "retry" && d.agtSaysPending, false);
  }
});

test("consulta: resultCode 9 é cancelamento; esgotadas as tentativas, desiste", () => {
  assert.deepEqual(decideAfterPoll(http(200, { resultCode: 9 }), 1), { kind: "cancelled" });
  assert.equal(decideAfterPoll(http(200, { resultCode: 8 }), 24).kind, "give_up");
});

test("estado do documento: V validado, I rejeitado, E09 e desconhecido ficam para a reconciliação", () => {
  const [valid, invalid] = readDocumentStatusList({
    documentStatusList: [
      { documentNo: "FT TEST/1", documentStatus: "V" },
      { documentNo: "FT TEST/2", documentStatus: "I", errorList: [{ errorCode: "E12", errorDescription: "x" }] },
    ],
  });
  assert.equal(documentStateAfterFinal(valid), "validated");
  assert.equal(documentStateAfterFinal(invalid), "rejected");
  const [dup] = readDocumentStatusList({
    documentStatusList: [{ documentNo: "FT TEST/3", documentStatus: "I", errorList: [{ errorCode: "E09", errorDescription: "já consta" }] }],
  });
  assert.equal(documentStateAfterFinal(dup), null);
  assert.equal(documentStateAfterFinal({ documentNo: "FT TEST/4", status: null, errors: [] }), null);
  assert.equal(documentStateAfterFinal(undefined), null);
});

test("recusa: cada documento leva os seus erros e os gerais; guarda-se código, descrição e o original", () => {
  const d = decideAfterSend(
    http(400, {
      errorList: [
        { idError: "E12", descriptionError: "linha", documentNo: "FT TEST/1" },
        { idError: "E04", descriptionError: "numberOfEntries errado" },
      ],
    }),
    1,
  );
  assert.equal(d.kind, "refused");
  if (d.kind !== "refused") return;
  assert.deepEqual(refusalErrorsFor("FT TEST/1", d.errors).map((e) => e.code), ["E12", "E04"]);
  assert.deepEqual(refusalErrorsFor("FT TEST/2", d.errors).map((e) => e.code), ["E04"]);
  const [stored] = storedErrors(refusalErrorsFor("FT TEST/1", d.errors));
  assert.deepEqual(stored, {
    code: "E12",
    description: "linha",
    documentNo: "FT TEST/1",
    raw: { idError: "E12", descriptionError: "linha", documentNo: "FT TEST/1" },
  });
});
