import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalize } from "../../src/modules/agt/signing/canonical-json.ts";

test("canónico: sem espaços nem quebras, aspas duplas, ordem de inserção", () => {
  const out = canonicalize({ productId: "Nome", productVersion: "1.0", softwareValidationNumber: "123" });
  assert.equal(out, '{"productId":"Nome","productVersion":"1.0","softwareValidationNumber":"123"}');
});

test("canónico: objectos aninhados e arrays", () => {
  assert.equal(canonicalize({ a: [1, { b: null }], c: true }), '{"a":[1,{"b":null}],"c":true}');
});

test("canónico: números sem formatação adicional", () => {
  assert.equal(canonicalize({ taxPayable: 70, netTotal: 500.5, q: 0.1 }), '{"taxPayable":70,"netTotal":500.5,"q":0.1}');
});

test("canónico: ordenação lexicográfica opcional", () => {
  assert.equal(canonicalize({ b: 1, a: { d: 1, c: 2 } }, { sortKeys: true }), '{"a":{"c":2,"d":1},"b":1}');
});

test("canónico: caracteres acentuados mantidos em UTF-8", () => {
  assert.equal(canonicalize({ n: "Facturação Lda" }), '{"n":"Facturação Lda"}');
});

test("canónico: rejeita valores que mudariam o conteúdo assinado", () => {
  assert.throws(() => canonicalize({ a: undefined }));
  assert.throws(() => canonicalize({ a: Number.NaN }));
  assert.throws(() => canonicalize({ a: Infinity }));
  assert.throws(() => canonicalize({ a: new Date() }));
  assert.throws(() => canonicalize({ a: () => 1 }));
});

test("integridade: a mesma entrada produz sempre o mesmo texto", () => {
  const obj = { x: "1", y: { z: 2 } };
  assert.equal(canonicalize(obj), canonicalize(structuredClone(obj)));
});
