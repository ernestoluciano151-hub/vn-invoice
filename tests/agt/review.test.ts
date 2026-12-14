// Revisão AGT no backoffice (F8). Puro, sem base nem rede. npm test.
// As respostas têm a forma da documentação AGT-FE v2; nenhuma veio da AGT.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONSULT_DECISIONS } from "../../src/modules/agt/submission/consult.ts";
import { buildAgtReview, environmentLabel, REVIEW_CHECK_DECISIONS, type AgtReviewRows } from "../../src/modules/agt/submission/review.ts";

const company = { tenantId: "t1", companyName: "Empresa Teste", environment: "homologation" };
const at = new Date("2026-12-14T10:00:00.000Z");
const empty: AgtReviewRows = { abandoned: [], latestChecks: [], listDifferences: [], pendingDays: [] };

test("sem casos, nada por rever", () => {
  assert.deepEqual(buildAgtReview(empty), { abandoned: [], unconfirmed: [], differences: [], pendingDays: [], total: 0 });
});

test("pedido abandonado: só os documentos ainda à espera; sem nenhum, sai da revisão", () => {
  const base = { ...company, submissionUuid: "u1", taxRegistrationNumber: "5000000000", requestId: null, sendAttempts: 3, pollAttempts: 0, createdAt: at };
  const view = buildAgtReview({
    ...empty,
    abandoned: [
      { ...base, documents: [{ documentNo: "FT A/1", agtState: "issued_pending_submission" }, { documentNo: "FT A/2", agtState: "validated" }] },
      { ...base, submissionUuid: "u2", documents: [{ documentNo: "FT A/3", agtState: "rejected" }] },
    ],
  });
  assert.equal(view.abandoned.length, 1);
  assert.deepEqual(view.abandoned[0].waiting, [{ documentNo: "FT A/1", stateLabel: "A aguardar submissão" }]);
  assert.equal(view.abandoned[0].attempts, "3 envio(s), 0 consulta(s) de estado");
  assert.equal(view.abandoned[0].environmentLabel, "Homologação (testes)");
});

test("consulta: E93, resposta por rever e recusa vão a revisão com os erros oficiais; validado, retry ou documento resolvido não", () => {
  const check = (decision: string, agtState: string, responseBody: unknown = null, httpStatus: number | null = 200) => ({
    ...company,
    documentNo: `FT A/${decision}`,
    agtState,
    decision,
    origin: "automatic",
    httpStatus,
    responseBody,
    createdAt: at,
  });
  const view = buildAgtReview({
    ...empty,
    latestChecks: [
      check("unknown", "submitted", { errorList: [{ idError: "E93", descriptionError: "Documento desconhecido" }] }, 400),
      check("unexpected", "pending_validation"),
      check("config_error", "issued_pending_submission", { errorEntry: { errorCode: "E08", errorDescription: "Assinatura inválida" } }, 400),
      check("validated", "validated"),
      check("retry", "submitted"),
      check("unknown", "rejected"),
    ],
  });
  assert.deepEqual(view.unconfirmed.map((u) => [u.documentNo, u.tone]), [["FT A/unknown", "danger"], ["FT A/unexpected", "warning"], ["FT A/config_error", "warning"]]);
  assert.deepEqual(view.unconfirmed[0].errors, [{ code: "E93", description: "Documento desconhecido" }]);
  assert.deepEqual(view.unconfirmed[2].errors, [{ code: "E08", description: "Assinatura inválida" }]);
  assert.deepEqual(view.unconfirmed[1].errors, []);
  assert.equal(view.unconfirmed[0].origin, "Reconciliação diária");
});

test("diferenças da lista: o número só na AGT primeiro; entradas estragadas ignoradas", () => {
  const day = (documentDate: string, differences: unknown) => ({ ...company, taxRegistrationNumber: "5000000000", documentDate, differences, createdAt: at });
  const view = buildAgtReview({
    ...empty,
    listDifferences: [
      day("2026-12-11", [
        { kind: "date_mismatch", documentNo: "FT A/2", ourDate: "2026-12-10", agtDate: "2026-12-11" },
        { kind: "listed_not_registered", documentNo: "FT A/4", agtState: "rejected" },
        { kind: "inventado", documentNo: "FT A/5" },
        { documentNo: 7 },
      ]),
      day("2026-12-10", [
        { kind: "only_at_agt", documentNo: "FT X/9", agtDate: "2026-12-10" },
        { kind: "validated_missing", documentNo: "FT A/1" },
      ]),
      day("2026-12-09", "não é lista"),
    ],
  });
  assert.deepEqual(
    view.differences.map((d) => [d.documentNo, d.label]),
    [
      ["FT X/9", "Número só na AGT"],
      ["FT A/2", "Data diferente"],
      ["FT A/4", "Listado apesar de não registado"],
      ["FT A/1", "Validado mas fora da lista"],
    ],
  );
  assert.equal(view.differences[1].detail, "Para nós o documento é de 2026-12-10; na AGT, de 2026-12-11.");
  assert.match(view.differences[2].detail, /Rejeitado/);
  assert.equal(view.total, 4);
});

test("dias por completar: motivo vazio diz que não há motivo", () => {
  const view = buildAgtReview({
    ...empty,
    pendingDays: [{ ...company, taxRegistrationNumber: "5000000000", documentDate: "2026-12-10", attempts: 2, lastReason: " ", lastAt: at }],
  });
  assert.equal(view.pendingDays[0].lastReason, "Sem motivo guardado");
  assert.equal(environmentLabel("production"), "Produção");
});

test("as decisões em revisão existem na lista das decisões da consulta", () => {
  for (const d of REVIEW_CHECK_DECISIONS) assert.ok((CONSULT_DECISIONS as readonly string[]).includes(d), d);
});
