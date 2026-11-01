// Fixtures: chaves RSA geradas no momento do teste. Nenhuma chave real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { inspect } from "node:util";
import { base64UrlDecode, base64UrlEncode } from "../../src/modules/agt/signing/base64url.ts";
import { SigningKey, signJws, verifyJws, JwsError } from "../../src/modules/agt/signing/jws.ts";
import {
  documentSignaturePayload,
  requestSignaturePayload,
  softwareSignaturePayload,
} from "../../src/modules/agt/signing/payloads.ts";

const pair2048 = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = SigningKey.fromKeyObject(pair2048.privateKey, "test");

test("base64url: sem padding e sem + /", () => {
  const bytes = Uint8Array.from([0xfb, 0xff, 0xfe, 0x00]);
  const enc = base64UrlEncode(bytes);
  assert.equal(enc, "-__-AA");
  assert.ok(!/[=+/]/.test(enc));
  assert.deepEqual([...base64UrlDecode(enc)], [...bytes]);
  assert.throws(() => base64UrlDecode("abc+/="));
});

test("JWS: três partes, cabeçalho RS256 e payload exacto", () => {
  const payload = softwareSignaturePayload({ productId: "VN INVOICE", productVersion: "0.1.0", softwareValidationNumber: "TEST-0" });
  const token = signJws(payload, key, { typ: "JWT" });
  const [h, p, s] = token.split(".");
  assert.ok(h && p && s);
  assert.equal(base64UrlDecode(h).toString(), '{"alg":"RS256","typ":"JWT"}');
  assert.equal(
    base64UrlDecode(p).toString(),
    '{"productId":"VN INVOICE","productVersion":"0.1.0","softwareValidationNumber":"TEST-0"}',
  );
  assert.equal(base64UrlDecode(s).length, 256); // RSA 2048 → 256 bytes
});

test("JWS: typ configurável (P-AGT-02)", () => {
  const token = signJws({ a: 1 }, key, { typ: "JOSE" });
  assert.equal(base64UrlDecode(token.split(".")[0]).toString(), '{"alg":"RS256","typ":"JOSE"}');
});

test("JWS: verificação com a chave pública correcta", () => {
  const token = signJws({ taxRegistrationNumber: "000000000", requestID: "1" }, key, { typ: "JWT" });
  const r = verifyJws(token, pair2048.publicKey);
  assert.equal(r.valid, true);
  if (r.valid) assert.deepEqual(r.payload, { taxRegistrationNumber: "000000000", requestID: "1" });
});

test("JWS: rejeita chave pública errada, payload alterado e algoritmo diferente", () => {
  const token = signJws({ v: 1 }, key, { typ: "JWT" });
  assert.equal(verifyJws(token, otherPair.publicKey).valid, false);

  const [h, , s] = token.split(".");
  const tampered = `${h}.${base64UrlEncode('{"v":2}')}.${s}`;
  assert.equal(verifyJws(tampered, pair2048.publicKey).valid, false);

  const noneHeader = `${base64UrlEncode('{"alg":"none","typ":"JWT"}')}.${token.split(".")[1]}.`;
  assert.equal(verifyJws(noneHeader, pair2048.publicKey).valid, false);
  assert.equal(verifyJws("a.b", pair2048.publicKey).valid, false);
});

test("Chaves: RSA abaixo de 2048 bits é rejeitada (AGT-SIG-02)", () => {
  const weak = generateKeyPairSync("rsa", { modulusLength: 1024 });
  assert.throws(() => SigningKey.fromKeyObject(weak.privateKey, "weak"), JwsError);
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
  assert.throws(() => SigningKey.fromKeyObject(ec.privateKey, "ec"), JwsError);
  assert.throws(() => SigningKey.fromKeyObject(pair2048.publicKey, "pub"), JwsError);
});

test("Chaves: a chave privada nunca aparece em JSON, String ou inspect", () => {
  const pem = pair2048.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const k = SigningKey.fromPem(pem, "secret");
  const fragment = pem.split("\n")[1];
  for (const out of [JSON.stringify({ k }), String(k), inspect(k)]) {
    assert.ok(!out.includes(fragment));
    assert.match(out, /REDACTED/);
  }
});

test("Chaves: erro de leitura não expõe o conteúdo", () => {
  try {
    SigningKey.fromPem("-----BEGIN PRIVATE KEY-----\nSEGREDO\n-----END PRIVATE KEY-----", "x");
    assert.fail("deveria falhar");
  } catch (e) {
    assert.ok(!(e as Error).message.includes("SEGREDO"));
  }
});

test("Payload jwsDocumentSignature: campos e ordem oficiais", () => {
  const p = documentSignaturePayload({
    companyName: "Cliente Teste",
    documentNo: "FT TESTE25/1",
    taxRegistrationNumber: "000000000",
    documentType: "FT",
    documentDate: "2026-10-29",
    customerTaxID: "999999999",
    customerCountry: "AO",
    documentTotals: { grossTotal: 570, netTotal: 500, taxPayable: 70 },
  });
  assert.deepEqual(Object.keys(p), [
    "documentNo", "taxRegistrationNumber", "documentType", "documentDate",
    "customerTaxID", "customerCountry", "companyName", "documentTotals",
  ]);
  assert.deepEqual(Object.keys(p.documentTotals), ["taxPayable", "netTotal", "grossTotal"]);
});

test("Payload jwsSignature: obterEstado assina só NIF + requestID", () => {
  const p = requestSignaturePayload("obterEstado", {
    schemaVersion: "2.0",
    taxRegistrationNumber: "000000000",
    requestID: "202500000000118",
    submissionUUID: "x",
  });
  assert.deepEqual(p, { taxRegistrationNumber: "000000000", requestID: "202500000000118" });
  assert.throws(() => requestSignaturePayload("obterEstado", { requestID: "1" }));
});
