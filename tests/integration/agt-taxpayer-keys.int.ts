// Cofre das chaves AGT dos contribuintes na base de testes (F6; decisões de 10/12/2026: chave-mestra num Docker
// secret, carregamento só pela equipa no backoffice, a chave substituída deixa de existir).
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
//
// Chaves RSA e chave-mestra geradas no momento; nenhuma chave real. A consulta ponta a ponta usa uma «AGT» falsa
// (FetchLike escrito aqui); qualquer pedido à rede verdadeira falha o teste.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { CREDENTIAL_MESSAGES, DbTaxpayerKeyProvider, type CredentialDb } from "../../src/modules/agt/keys/credential-repository.ts";
import { KeyNotConfiguredError } from "../../src/modules/agt/keys/key-provider.ts";
import { fingerprintOf, KEY_FILE_MESSAGES } from "../../src/modules/agt/keys/taxpayer-key-file.ts";
import { AGT_KEY_MESSAGES, agtKeyPanel, revokeAgtKey, uploadAgtKey } from "../../src/modules/platform-admin/agt-keys-store.ts";
import { TEAM_MESSAGES } from "../../src/modules/platform-admin/domain/team.ts";

const url = process.env.TEST_DATABASE_URL;
const REASON = "Chave de testes do ensaio de homologação";

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

const newPair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const pemOf = (pair: ReturnType<typeof newPair>) => Buffer.from(pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString());

describe("cofre das chaves AGT dos contribuintes", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  let networkCalls = 0;
  const realFetch = globalThis.fetch;
  const masterKey = randomBytes(32).toString("base64");
  const actorId = `equipa-${randomUUID()}`;

  /** Ambiente do ensaio com as empresas dadas; `master` substitui a chave-mestra ("" tira-a). */
  const envFor = (tenants: string[], master = masterKey) => ({
    AGT_ENVIRONMENT: "homologation",
    AGT_BASE_URL: "https://agt-falsa.invalid",
    AGT_USERNAME: "teste",
    AGT_PASSWORD: "teste",
    AGT_SOFTWARE_VALIDATION_NUMBER: "TEST-0",
    AGT_SOFTWARE_PRIVATE_KEY_PATH: "/nao/usado/nos/testes.pem",
    AGT_SIGNATURE_VERSION: "1",
    AGT_TRIAL_TENANT_IDS: tenants.join(","),
    AGT_KEY_ENCRYPTION_KEY: master,
  });

  const audit = (tenantId: string) => (entry: { action: string; reason: string; metadata: Record<string, unknown> }) => ({
    action: entry.action,
    actorId,
    actorRole: "PLATFORM_ADMIN",
    targetType: "company",
    targetId: tenantId,
    tenantId,
    reason: entry.reason,
    metadata: entry.metadata as object,
  });

  async function newCompany(withNif = true): Promise<{ tenantId: string; nif: string }> {
    const tenantId = `agt-key-${randomUUID()}`;
    const nif = `5${randomInt(100_000_000, 1_000_000_000)}`;
    await base.organization.create({ data: { id: tenantId, name: tenantId, slug: tenantId, createdAt: new Date() } });
    await base.companyProfile.create({ data: { tenantId, name: "Teste", taxId: withNif ? nif : null, data: {} } });
    return { tenantId, nif };
  }

  const upload = (tenantId: string, file: Buffer, env = envFor([tenantId]), extra: { passphrase?: string; reason?: unknown } = {}) =>
    uploadAgtKey(base, { tenantId, file, passphrase: extra.passphrase, reason: extra.reason ?? REASON, actorId, env }, audit(tenantId));
  const provider = (tenantId: string, master = masterKey, logs: string[] = []) =>
    new DbTaxpayerKeyProvider(scopedToTenant(base, tenantId) as unknown as CredentialDb, "homologation", () => master, (m) => logs.push(m));
  const rowsOf = (tenantId: string) => base.agtTaxpayerCredential.findMany({ where: { tenantId }, orderBy: { uploadedAt: "asc" } });

  before(async () => {
    globalThis.fetch = (async () => {
      networkCalls += 1;
      throw new Error("rede proibida nos testes");
    }) as typeof fetch;
    base = createPrismaClient(url!);
  });

  after(async () => {
    globalThis.fetch = realFetch;
    assert.equal(networkCalls, 0, "nenhum pedido pode sair para a rede");
    // A base de testes é descartável: as linhas do cofre não se apagam (gatilho), de propósito.
    await base?.$disconnect();
  });

  test("carregar: guarda cifrada, com o NIF da ficha, e a chave aberta assina como a original", async () => {
    const c = await newCompany();
    const pair = newPair();
    const result = await upload(c.tenantId, pemOf(pair));
    assert.deepEqual(result, { ok: true, replaced: false, fingerprint: fingerprintOf(pair.publicKey) });

    const [row] = await rowsOf(c.tenantId);
    assert.equal(row.taxRegistrationNumber, c.nif);
    assert.equal(row.environment, "homologation");
    assert.equal(row.uploadedBy, actorId);
    assert.ok(row.ciphertext && row.wrappedDek);
    const der = Buffer.from(pair.privateKey.export({ type: "pkcs8", format: "der" }));
    assert.equal(Buffer.from(row.ciphertext).includes(der.subarray(40, 80)), false, "a base não tem a chave em claro");

    const key = await provider(c.tenantId).getTaxpayerKey(c.tenantId, c.nif);
    assert.equal(fingerprintOf(key.publicKey()), fingerprintOf(pair.publicKey));

    // Auditoria da plataforma com o motivo; a da empresa sem ele. Nenhuma leva a chave.
    const platform = await base.platformAuditLog.findMany({ where: { tenantId: c.tenantId } });
    assert.deepEqual(platform.map((p) => [p.action, p.reason]), [["agt.taxpayer_key_stored", REASON]]);
    const company = await base.auditLog.findMany({ where: { tenantId: c.tenantId } });
    assert.deepEqual(company.map((a) => a.action), ["agt.taxpayer_key_stored"]);
    assert.doesNotMatch(JSON.stringify([platform, company]), /PRIVATE KEY|MII|senha/);
  });

  test("substituir: a anterior fica só com impressão digital e datas; a nova é a única em uso", async () => {
    const c = await newCompany();
    const first = newPair();
    const second = newPair();
    await upload(c.tenantId, pemOf(first));
    const passphrase = "senha de teste";
    const encrypted = Buffer.from(second.privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase }).toString());
    assert.equal((await upload(c.tenantId, encrypted, envFor([c.tenantId]), { passphrase })).ok && true, true);

    const [old, current] = await rowsOf(c.tenantId);
    assert.equal(old.publicKeyFingerprint, fingerprintOf(first.publicKey));
    assert.ok(old.revokedAt && old.revokedBy === actorId);
    assert.equal(old.ciphertext, null, "o cifrado da chave substituída foi apagado");
    assert.equal(old.wrappedDek, null);
    assert.equal(current.revokedAt, null);
    const key = await provider(c.tenantId).getTaxpayerKey(c.tenantId, c.nif);
    assert.equal(fingerprintOf(key.publicKey()), fingerprintOf(second.publicKey));
    assert.deepEqual((await base.platformAuditLog.findMany({ where: { tenantId: c.tenantId }, orderBy: { occurredAt: "asc" } })).map((p) => p.action), ["agt.taxpayer_key_stored", "agt.taxpayer_key_replaced"]);

    const panel = await agtKeyPanel(base, c.tenantId, envFor([c.tenantId]));
    assert.equal(panel.blocked, null);
    assert.equal(panel.active?.nif, c.nif);
    assert.equal(panel.history.length, 1);
    assert.doesNotMatch(JSON.stringify(panel), /ciphertext|wrappedDek/);
  });

  test("retirar: apaga os cifrados e a empresa deixa de assinar; sem chave em uso, recusa", async () => {
    const c = await newCompany();
    await upload(c.tenantId, pemOf(newPair()));
    assert.equal((await revokeAgtKey(base, { tenantId: c.tenantId, reason: "x", actorId }, audit(c.tenantId))).ok, false, "motivo curto demais");
    const result = await revokeAgtKey(base, { tenantId: c.tenantId, reason: REASON, actorId }, audit(c.tenantId));
    assert.equal(result.ok, true);
    const [row] = await rowsOf(c.tenantId);
    assert.ok(row.revokedAt && !row.ciphertext && !row.wrappedDek);
    await assert.rejects(provider(c.tenantId).getTaxpayerKey(c.tenantId, c.nif), (e: unknown) => e instanceof KeyNotConfiguredError && e.message === CREDENTIAL_MESSAGES.missing);
    assert.deepEqual(await revokeAgtKey(base, { tenantId: c.tenantId, reason: REASON, actorId }, audit(c.tenantId)), { ok: false, error: AGT_KEY_MESSAGES.noActive });
  });

  test("recusas: fora do ensaio, sem NIF, sem chave-mestra, sem motivo e ficheiros inválidos não gravam nada", async () => {
    const c = await newCompany();
    const pem = pemOf(newPair());
    assert.deepEqual(await upload(c.tenantId, pem, envFor([])), { ok: false, error: AGT_KEY_MESSAGES.notTrial });
    assert.deepEqual(await upload(c.tenantId, pem, { ...envFor([c.tenantId]), AGT_ENVIRONMENT: "disabled" }), { ok: false, error: AGT_KEY_MESSAGES.notTrial });
    const noMaster = await upload(c.tenantId, pem, envFor([c.tenantId], ""));
    assert.equal(noMaster.ok, false);
    assert.match(!noMaster.ok ? noMaster.error : "", /chave-mestra/);
    assert.deepEqual(await upload(c.tenantId, pem, envFor([c.tenantId]), { reason: "  " }), { ok: false, error: TEAM_MESSAGES.reasonRequired });
    assert.deepEqual(await upload(c.tenantId, Buffer.from(newPair().publicKey.export({ type: "spki", format: "pem" }).toString())), { ok: false, error: KEY_FILE_MESSAGES.publicKey });
    const noNif = await newCompany(false);
    assert.deepEqual(await upload(noNif.tenantId, pem), { ok: false, error: AGT_KEY_MESSAGES.noNif });
    assert.equal((await rowsOf(c.tenantId)).length + (await rowsOf(noNif.tenantId)).length, 0);
    assert.equal(await base.platformAuditLog.count({ where: { tenantId: { in: [c.tenantId, noNif.tenantId] } } }), 0);
    const panel = await agtKeyPanel(base, c.tenantId, envFor([]));
    assert.equal(panel.blocked, AGT_KEY_MESSAGES.notTrial);
  });

  test("isolamento: outra empresa, outro NIF, outra chave-mestra ou o cifrado copiado para outra linha não abrem", async () => {
    const a = await newCompany();
    const b = await newCompany();
    await upload(a.tenantId, pemOf(newPair()));
    await upload(b.tenantId, pemOf(newPair()));

    // A empresa B não chega à chave da A, nem pedindo-a pelo id da A.
    await assert.rejects(provider(b.tenantId).getTaxpayerKey(a.tenantId, a.nif), /tenantId diferente|ainda não está guardada/);
    assert.equal(await scopedToTenant(base, b.tenantId).agtTaxpayerCredential.count({ where: { taxRegistrationNumber: a.nif } }), 0);
    await assert.rejects(scopedToTenant(base, b.tenantId).agtTaxpayerCredential.findMany({ where: { tenantId: a.tenantId } }), /tenantId diferente/);

    // NIF diferente do titular (a empresa mudou de NIF): não assina.
    await assert.rejects(provider(a.tenantId).getTaxpayerKey(a.tenantId, b.nif), (e: unknown) => e instanceof KeyNotConfiguredError && e.message === CREDENTIAL_MESSAGES.otherNif);

    // Outra chave-mestra ou nenhuma: não abre, a interface só diz isso e o log não leva bytes.
    const logs: string[] = [];
    for (const master of [randomBytes(32).toString("base64"), ""]) {
      await assert.rejects(provider(a.tenantId, master, logs).getTaxpayerKey(a.tenantId, a.nif), (e: unknown) => e instanceof KeyNotConfiguredError && e.message === CREDENTIAL_MESSAGES.vault);
    }
    assert.equal(logs.length, 2);
    assert.match(logs[0], /outra chave-mestra/);
    assert.match(logs[1], /não está configurada/);
    assert.doesNotMatch(logs.join(" "), new RegExp(masterKey.slice(0, 12).replace(/[+/]/g, ".")));

    // O cifrado da A copiado para uma linha nova da B (a mesma chave-mestra) não abre: os dados autenticados não batem.
    const [rowA] = await rowsOf(a.tenantId);
    await revokeAgtKey(base, { tenantId: b.tenantId, reason: REASON, actorId }, audit(b.tenantId));
    await base.agtTaxpayerCredential.create({
      data: { ...rowA, tenantId: b.tenantId, id: randomUUID(), taxRegistrationNumber: b.nif, uploadedAt: new Date(), revokedAt: null, revokedBy: null },
    });
    await assert.rejects(provider(b.tenantId, masterKey, logs).getTaxpayerKey(b.tenantId, b.nif), (e: unknown) => e instanceof KeyNotConfiguredError && e.message === CREDENTIAL_MESSAGES.vault);
  });

  test("guardas da base: só homologação, uma em uso, só se retira, nada se apaga", async () => {
    const c = await newCompany();
    await upload(c.tenantId, pemOf(newPair()));
    const [row] = await rowsOf(c.tenantId);
    const key = { tenantId_id: { tenantId: c.tenantId, id: row.id } };
    const copy = { ...row, id: randomUUID(), uploadedAt: new Date() };

    await rejectsWith(base.agtTaxpayerCredential.create({ data: copy }), "23505"); // segunda em uso
    await rejectsWith(base.agtTaxpayerCredential.create({ data: { ...copy, environment: "production" } }), "23514");
    await rejectsWith(base.agtTaxpayerCredential.create({ data: { ...copy, modulusBits: 1024, revokedAt: new Date(), revokedBy: actorId, ciphertext: null, wrappedDek: null } }), "23514");
    await rejectsWith(base.agtTaxpayerCredential.create({ data: { ...copy, revokedAt: new Date(), revokedBy: actorId } }), "23514"); // retirada com cifrados
    await rejectsWith(base.agtTaxpayerCredential.update({ where: key, data: { taxRegistrationNumber: "5000000000" } }), "42501");
    await rejectsWith(base.agtTaxpayerCredential.update({ where: key, data: { ciphertext: new Uint8Array([1]) } }), "42501");
    await rejectsWith(base.agtTaxpayerCredential.update({ where: key, data: { revokedAt: new Date(), revokedBy: actorId } }), "42501"); // retirar sem apagar
    await rejectsWith(base.agtTaxpayerCredential.delete({ where: key }), "42501");
    await base.agtTaxpayerCredential.update({ where: key, data: { revokedAt: new Date(), revokedBy: actorId, ciphertext: null, wrappedDek: null } });
    await rejectsWith(base.agtTaxpayerCredential.update({ where: key, data: { revokedBy: "outra pessoa" } }), "42501"); // retirada não muda
    await rejectsWith(base.$executeRawUnsafe(`truncate "agt_taxpayer_credential"`), "42501");
  });
});
