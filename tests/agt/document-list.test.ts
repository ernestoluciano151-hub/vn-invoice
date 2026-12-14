// Reconciliação com listarFacturas (F8 parte 2). Puro, sem base nem rede. npm test.
// As respostas têm a forma da documentação AGT-FE v2 «Listar Facturas Electrónicas»; nenhuma veio da AGT.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { AgtConfigError, loadAgtConfig } from "../../src/modules/agt/config/environments.ts";
import { interpretResponse } from "../../src/modules/agt/http/client.ts";
import { SigningKey, verifyJws } from "../../src/modules/agt/signing/jws.ts";
import {
  addDays,
  compareDay,
  daysToList,
  decideListPage,
  LIST_DIFFERENCE_KINDS,
  pageCount,
  type ListedDocument,
} from "../../src/modules/agt/submission/document-list.ts";
import { buildListDocumentsRequest } from "../../src/modules/agt/submission/request-builder.ts";

const http = (status: number, body: unknown) => interpretResponse(status, body);
const entry = (documentNo: string, documentDate = "2026-12-10", customerAcceptance = "N") => ({
  documentInfo: { supplierTaxRegistrationNumber: "5000000000", documentNo, documentStatus: "N", documentDate, documentType: "FT" },
  customerAcceptance,
});

const ENV = {
  AGT_ENVIRONMENT: "homologation",
  AGT_BASE_URL: "https://agt-falsa.invalid",
  AGT_USERNAME: "teste",
  AGT_PASSWORD: "teste",
  AGT_SOFTWARE_VALIDATION_NUMBER: "TEST-0",
  AGT_SOFTWARE_PRIVATE_KEY_PATH: "/nao/usado.pem",
  AGT_SIGNATURE_VERSION: "1",
};

test("página da v2: total e documentos dentro de documentInfo, com a aceitação do adquirente", () => {
  const d = decideListPage(http(200, { documentListResult: { documentResultCount: 12, documentResultList: [entry("FT A/1"), entry("FT A/2", "2026-12-10", "R")] } }));
  assert.equal(d.kind, "page");
  assert.equal(d.kind === "page" && d.count, 12);
  assert.deepEqual(d.kind === "page" && d.documents[1], {
    documentNo: "FT A/2",
    documentDate: "2026-12-10",
    documentType: "FT",
    documentStatus: "N",
    customerAcceptance: "R",
  });
});

test("página da v1 (documentNo direto) e lista vazia também se lêem", () => {
  const v1 = decideListPage(http(200, { documentResultCount: 1, documentResultList: [{ documentNo: "FT A/1", documentDate: "2026-12-10" }] }));
  assert.equal(v1.kind === "page" && v1.documents[0].documentNo, "FT A/1");
  const empty = decideListPage(http(200, { documentListResult: { documentResultCount: 0 } }));
  assert.deepEqual(empty, { kind: "page", count: 0, documents: [] });
});

test("abrandar, rede e 5xx tentam noutro dia; NIF, estrutura e assinaturas são configuração", () => {
  assert.equal(decideListPage(http(429, { errorEntry: { errorCode: "E98", errorDescription: "demasiadas solicitações" } })).kind, "retry");
  assert.equal(decideListPage({ kind: "timeout" }).kind, "retry");
  assert.equal(decideListPage({ kind: "network_error", message: "x" }).kind, "retry");
  assert.equal(decideListPage(http(503, null)).kind, "retry");
  for (const code of ["E94", "E96", "E08", "E31", "E39"]) {
    assert.equal(decideListPage(http(code === "E94" ? 422 : 400, { errorEntry: { errorCode: code, errorDescription: "x" } })).kind, "config_error", code);
  }
  assert.equal(decideListPage(http(401, null)).kind, "config_error");
});

test("sem total, lista que não é lista, documento sem número ou mais de 10: fica por reconciliar", () => {
  assert.equal(decideListPage(http(200, { documentListResult: { documentResultList: [] } })).kind, "unexpected");
  assert.equal(decideListPage(http(200, { documentResultCount: 1, documentResultList: {} })).kind, "unexpected");
  assert.equal(decideListPage(http(200, { documentResultCount: 1, documentResultList: [{ documentInfo: {} }] })).kind, "unexpected");
  const eleven = Array.from({ length: 11 }, (_, i) => entry(`FT A/${i + 1}`));
  assert.equal(decideListPage(http(200, { documentResultCount: 11, documentResultList: eleven })).kind, "unexpected");
  assert.equal(decideListPage(http(200, null)).kind, "unexpected");
});

test("páginas: pelo menos uma, de 10 em 10", () => {
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(10), 1);
  assert.equal(pageCount(11), 2);
});

test("comparação: só na AGT, data diferente, validado que falta e rejeitado listado; pendentes não contam", () => {
  const day = "2026-12-10";
  const listed: ListedDocument[] = [
    { documentNo: "FT A/1", documentDate: day, documentType: "FT", documentStatus: "N", customerAcceptance: "N" },
    { documentNo: "FT A/2", documentDate: day, documentType: "FT", documentStatus: "N", customerAcceptance: "N" },
    { documentNo: "FT A/9", documentDate: day, documentType: "FT", documentStatus: "N", customerAcceptance: "N" },
    { documentNo: "FT A/8", documentDate: day, documentType: "FT", documentStatus: "N", customerAcceptance: "N" },
    { documentNo: "FT A/4", documentDate: day, documentType: "FT", documentStatus: "N", customerAcceptance: "N" },
  ];
  const ours = [
    { documentNo: "FT A/1", issueDate: day, agtState: "validated" },
    { documentNo: "FT A/2", issueDate: day, agtState: "submitted" },
    { documentNo: "FT A/3", issueDate: day, agtState: "validated" },
    { documentNo: "FT A/4", issueDate: day, agtState: "rejected" },
    { documentNo: "FT A/5", issueDate: day, agtState: "pending_validation" },
  ];
  const differences = compareDay(day, listed, ours, new Map([["FT A/8", "2026-12-09"]]));
  assert.deepEqual(differences, [
    { kind: "only_at_agt", documentNo: "FT A/9", agtDate: day },
    { kind: "date_mismatch", documentNo: "FT A/8", ourDate: "2026-12-09", agtDate: day },
    { kind: "listed_not_registered", documentNo: "FT A/4", agtState: "rejected" },
    { kind: "validated_missing", documentNo: "FT A/3" },
  ]);
  for (const d of differences) assert.ok((LIST_DIFFERENCE_KINDS as readonly string[]).includes(d.kind));
  assert.deepEqual(compareDay(day, [], [{ documentNo: "FT A/2", issueDate: day, agtState: "submitted" }], new Map()), []);
});

test("dias a pedir: assentes há 2 dias, no máximo 7 para trás, desde a primeira série, sem os feitos nem os tentados hoje", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.deepEqual(daysToList("2026-12-14", "2026-12-01", new Set(), new Set()), [
    "2026-12-06",
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
  ]);
  assert.deepEqual(daysToList("2026-12-14", "2026-12-11", new Set(["2026-12-11"]), new Set(["2026-12-12"])), []);
  assert.deepEqual(daysToList("2026-12-14", "2026-12-13", new Set(), new Set()), []);
});

test("assinatura da lista: requestedPage por omissão, page ou nada por variável (I-28); NIF e datas sempre", () => {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const key = SigningKey.fromKeyObject(pair.privateKey, "teste");
  const signed = (extra: Record<string, string>) => {
    const config = loadAgtConfig({ ...ENV, ...extra });
    const body = buildListDocumentsRequest({ queryStartDate: "2026-12-10", queryEndDate: "2026-12-10", page: 2, size: 10 }, {
      config,
      softwareKey: key,
      taxpayerKey: key,
      taxRegistrationNumber: "5000000000",
    });
    assert.equal(body.page, 2);
    assert.equal(body.size, 10);
    assert.equal(body.tipoListagem, "EMITIDAS");
    const result = verifyJws(String(body.jwsSignature), pair.publicKey);
    assert.ok(result.valid);
    return result.valid ? result.payload : {};
  };
  const base = { taxRegistrationNumber: "5000000000", queryStartDate: "2026-12-10", queryEndDate: "2026-12-10" };
  assert.deepEqual(signed({}), { ...base, requestedPage: 2 });
  assert.deepEqual(signed({ AGT_LIST_SIGNATURE_PAGE_FIELD: "page" }), { ...base, page: 2 });
  assert.deepEqual(signed({ AGT_LIST_SIGNATURE_PAGE_FIELD: "none" }), base);
  assert.throws(() => loadAgtConfig({ ...ENV, AGT_LIST_SIGNATURE_PAGE_FIELD: "pagina" }), AgtConfigError);
});

test("caminho da lista em homologação com /ws/ (I-02), sobreponível; em produção sem /ws/", () => {
  assert.equal(loadAgtConfig(ENV).paths.listarFacturas, "/sigt/fe/ws/v1/listarFacturas");
  assert.equal(loadAgtConfig(ENV).paths.consultarFactura, "/sigt/fe/v1/consultarFactura");
  assert.equal(loadAgtConfig({ ...ENV, AGT_PATH_LISTARFACTURAS: "/outro/listarFacturas" }).paths.listarFacturas, "/outro/listarFacturas");
  assert.equal(loadAgtConfig({ AGT_ENVIRONMENT: "mock" }).paths.listarFacturas, "/sigt/fe/v1/listarFacturas");
});

test("os tipos de diferença batem com a verificação da base (agt_document_list_check_differences_check)", () => {
  const sql = readFileSync(new URL("../../prisma/migrations/20261214100000_agt_document_list_check/migration.sql", import.meta.url), "utf8");
  const inSql = [...sql.matchAll(/@\.kind == "([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(inSql, [...LIST_DIFFERENCE_KINDS]);
});
