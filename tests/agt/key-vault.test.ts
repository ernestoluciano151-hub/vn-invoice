// Cofre das chaves dos contribuintes (F6): cifra em envelope e leitura do ficheiro da chave. Só chaves geradas aqui;
// nenhuma chave real. npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { inspect } from "node:util";
import { credentialAad, KeyVaultError, masterKeyId, openPrivateKey, parseMasterKey, sealPrivateKey } from "../../src/modules/agt/keys/envelope.ts";
import { fingerprintOf, KEY_FILE_MESSAGES, MAX_KEY_FILE_BYTES, readTaxpayerKeyFile, shortFingerprint } from "../../src/modules/agt/keys/taxpayer-key-file.ts";
import { SigningKey } from "../../src/modules/agt/signing/jws.ts";

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pkcs8Pem = rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const master = () => randomBytes(32);
const aadFor = (tenantId = "t1", nif = "5000000001", credentialId = "c1") => credentialAad({ tenantId, taxRegistrationNumber: nif, environment: "homologation", credentialId });

test("chave-mestra: 32 bytes em base64, e as mensagens nunca a repetem", () => {
  const key = master();
  assert.deepEqual(parseMasterKey(key.toString("base64")), key);
  assert.deepEqual(parseMasterKey(`  ${key.toString("base64")}\n`), key);
  for (const bad of [undefined, "", "   ", "não é base64!", randomBytes(16).toString("base64"), randomBytes(64).toString("base64")]) {
    assert.throws(() => parseMasterKey(bad), (error: unknown) => error instanceof KeyVaultError && (!bad?.trim() || !error.message.includes(bad.trim())));
  }
  assert.match(masterKeyId(key), /^[0-9a-f]{16}$/);
  assert.equal(masterKeyId(key), masterKeyId(Buffer.from(key)));
  assert.notEqual(masterKeyId(key), masterKeyId(master()));
});

test("envelope: abre com a mesma chave-mestra e a mesma linha; cada cifra é diferente", () => {
  const der = Buffer.from(rsa.privateKey.export({ type: "pkcs8", format: "der" }));
  const kek = master();
  const a = sealPrivateKey(der, kek, aadFor());
  const b = sealPrivateKey(der, kek, aadFor());
  assert.notDeepEqual(a.ciphertext, b.ciphertext, "IV e DEK novos em cada cifra");
  assert.notDeepEqual(a.wrappedDek, b.wrappedDek);
  assert.equal(a.ciphertext.includes(der.subarray(40, 80)), false, "o cifrado não contém a chave em claro");
  assert.deepEqual(openPrivateKey(a, kek, aadFor()), der);
});

test("envelope: outra chave-mestra, outra empresa, outro NIF, outra linha ou um byte mudado não abrem", () => {
  const der = Buffer.from(rsa.privateKey.export({ type: "pkcs8", format: "der" }));
  const kek = master();
  const sealed = sealPrivateKey(der, kek, aadFor());
  const refuses = (fn: () => unknown, pattern: RegExp) => assert.throws(fn, (e: unknown) => e instanceof KeyVaultError && pattern.test(e.message));
  refuses(() => openPrivateKey(sealed, master(), aadFor()), /outra chave-mestra/);
  refuses(() => openPrivateKey({ ...sealed, masterKeyId: masterKeyId(master()) }, kek, aadFor()), /outra chave-mestra/);
  refuses(() => openPrivateKey(sealed, kek, aadFor("t2")), /Não foi possível abrir/);
  refuses(() => openPrivateKey(sealed, kek, aadFor("t1", "5000000002")), /Não foi possível abrir/);
  refuses(() => openPrivateKey(sealed, kek, aadFor("t1", "5000000001", "c2")), /Não foi possível abrir/);
  const flipped = Buffer.from(sealed.ciphertext);
  flipped[flipped.length - 1] ^= 1;
  refuses(() => openPrivateKey({ ...sealed, ciphertext: flipped }, kek, aadFor()), /Não foi possível abrir/);
  const wrapped = Buffer.from(sealed.wrappedDek);
  wrapped[20] ^= 1;
  refuses(() => openPrivateKey({ ...sealed, wrappedDek: wrapped }, kek, aadFor()), /Não foi possível abrir/);
  refuses(() => openPrivateKey({ ...sealed, ciphertext: Buffer.from([1, 2, 3]) }, kek, aadFor()), /formato/);
});

test("ficheiro: PEM PKCS#8, PKCS#1 e PKCS#8 cifrado com senha dão a mesma chave e a mesma impressão digital", () => {
  const plain = readTaxpayerKeyFile(pkcs8Pem);
  const pkcs1 = readTaxpayerKeyFile(rsa.privateKey.export({ type: "pkcs1", format: "pem" }).toString());
  const encryptedPem = rsa.privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "senha de teste" }).toString();
  const encrypted = readTaxpayerKeyFile(Buffer.from(encryptedPem), "senha de teste");
  assert.ok(plain.ok && pkcs1.ok && encrypted.ok);
  const expected = fingerprintOf(rsa.publicKey);
  for (const r of [plain, pkcs1, encrypted]) {
    assert.equal(r.value.fingerprint, expected);
    assert.equal(r.value.modulusBits, 2048);
    assert.deepEqual(r.value.pkcs8Der, Buffer.from(rsa.privateKey.export({ type: "pkcs8", format: "der" })));
  }
  assert.match(expected, /^[0-9a-f]{64}$/);
  assert.equal(shortFingerprint(expected), `${expected.slice(0, 4)} ${expected.slice(4, 8)} ${expected.slice(8, 12)} ${expected.slice(12, 16)}`);

  // Sem senha, senha errada: mensagens próprias, sem pedaços do ficheiro.
  assert.deepEqual(readTaxpayerKeyFile(encryptedPem), { ok: false, error: KEY_FILE_MESSAGES.needsPassphrase });
  const wrong = readTaxpayerKeyFile(encryptedPem, "outra");
  assert.deepEqual(wrong, { ok: false, error: KEY_FILE_MESSAGES.unreadable });
});

test("ficheiro: recusa o que não é uma chave privada RSA de 2048 bits ou mais", () => {
  const weak = generateKeyPairSync("rsa", { modulusLength: 1024 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const pub = rsa.publicKey.export({ type: "spki", format: "pem" }).toString();
  const cases: [string | Buffer, string][] = [
    ["", KEY_FILE_MESSAGES.empty],
    [Buffer.alloc(MAX_KEY_FILE_BYTES + 1, 65), KEY_FILE_MESSAGES.tooBig],
    ["isto não é uma chave", KEY_FILE_MESSAGES.notPem],
    [pub, KEY_FILE_MESSAGES.publicKey],
    [weak, KEY_FILE_MESSAGES.weak],
    [ec, KEY_FILE_MESSAGES.notRsa],
    ["-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n", KEY_FILE_MESSAGES.unreadable],
  ];
  for (const [file, error] of cases) assert.deepEqual(readTaxpayerKeyFile(file), { ok: false, error });
});

test("ponta a ponta: cifrada, aberta e usada para assinar; a chave aberta não aparece em logs", () => {
  const read = readTaxpayerKeyFile(pkcs8Pem);
  assert.ok(read.ok);
  const kek = master();
  const sealed = sealPrivateKey(read.value.pkcs8Der, kek, aadFor());
  const der = openPrivateKey(sealed, kek, aadFor());
  const key = SigningKey.fromKeyObject(createPrivateKey({ key: der, format: "der", type: "pkcs8" }), "taxpayer");
  const data = Buffer.from("documento de teste");
  assert.equal(verify("sha256", data, createPublicKey(pkcs8Pem), key.sign(data)), true);
  assert.equal(fingerprintOf(key.publicKey()), read.value.fingerprint);
  assert.doesNotMatch(`${inspect(key)} ${JSON.stringify({ key })} ${String(key)}`, /BEGIN|MII/);
});
