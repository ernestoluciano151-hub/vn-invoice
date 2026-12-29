// Brevo, etapa B1 (docs/brevo.md §3, passo 8): os testes que bloqueiam a conclusão, na base de testes, com o
// cliente falso ou com o cliente real e um fetch falso. Nada sai da máquina: um espião da rede conta qualquer
// pedido e faz falhar o teste.
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { CONSENT_TEXT_VERSION } from "../../src/modules/communications/domain/consent.ts";
import { createBrevoMarketingContacts } from "../../src/modules/communications/marketing/brevo-client.ts";
import { BREVO_WEBHOOK_HEADER, loadMarketingConfig } from "../../src/modules/communications/marketing/config.ts";
import { createDisabledMarketingContacts, createFakeMarketingContacts } from "../../src/modules/communications/marketing/contacts.ts";
import { syncKeys } from "../../src/modules/communications/marketing/domain/sync.ts";
import { createBrevoOptOut } from "../../src/modules/communications/marketing/opt-out.ts";
import { createMarketingSync } from "../../src/modules/communications/marketing/sync-store.ts";
import { handleBrevoWebhook } from "../../src/modules/communications/marketing/webhook-handler.ts";
import { testTaxId } from "./test-tax-id.ts";

const url = process.env.TEST_DATABASE_URL;
const startedAt = new Date();
const SECRET = "w".repeat(48);
const TAX_ID = "5417000001";
/** NIF das empresas criadas aqui: únicos na base de testes, que acumula, e nenhum pode sair para a Brevo. */
const companyTaxIds: string[] = [];

describe("Brevo: fila de sincronização e webhook", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let db: PrismaClient;
  let fetchCalls = 0;
  const realFetch = globalThis.fetch;

  /** Uma pessoa proprietária de uma empresa em trial, com NIF no registo e na empresa (para provar que não sai). */
  async function person(opts: { consent?: boolean; textVersion?: string } = {}) {
    const id = randomUUID();
    const tenantId = randomUUID();
    const email = `brevo-${id}@exemplo.test`;
    await db.user.create({ data: { id, name: "Ana Maria Teste", email, emailVerified: true, signupTaxId: TAX_ID } });
    await db.organization.create({ data: { id: tenantId, name: `Loja ${id.slice(0, 8)}`, slug: tenantId, createdAt: new Date() } });
    await db.member.create({ data: { id: randomUUID(), organizationId: tenantId, userId: id, role: "owner", createdAt: new Date() } });
    const companyTaxId = testTaxId();
    companyTaxIds.push(companyTaxId);
    await db.companyProfile.create({ data: { tenantId, name: "Loja", taxId: companyTaxId, data: {} as never } });
    await db.subscription.create({ data: { tenantId, status: "trialing", trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 30 * 86_400_000) } });
    if (opts.consent !== undefined) await setConsent(id, opts.consent, opts.textVersion);
    return { id, tenantId, email };
  }

  /** O que recordConsents grava: a preferência e a prova. */
  async function setConsent(userId: string, value: boolean, textVersion = CONSENT_TEXT_VERSION) {
    const eventId = randomUUID();
    await db.communicationPreference.upsert({ where: { userId }, create: { userId, commercial: value }, update: { commercial: value } });
    await db.consentEvent.create({ data: { id: eventId, userId, purpose: "commercial", value, source: "preferences", textVersion } });
    return eventId;
  }

  function enabledSync() {
    const fake = createFakeMarketingContacts();
    return { fake, sync: createMarketingSync(db, fake.contacts, { enabled: true }) };
  }

  before(() => {
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error("rede proibida nos testes");
    }) as typeof fetch;
    db = createPrismaClient(url!);
  });
  beforeEach(async () => {
    // Linhas de execuções anteriores não interferem: ficam fechadas.
    await db.marketingSyncOutbox.updateMany({ where: { status: { in: ["pending", "sending"] }, createdAt: { lt: startedAt } }, data: { status: "failed" } });
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$disconnect();
    assert.equal(fetchCalls, 0, "nenhum pedido à rede");
  });

  test("sem consentimento, o contacto nunca chega à Brevo (nem com um «sim» a um texto antigo)", async () => {
    const { fake, sync } = enabledSync();
    const none = await person();
    const old = await person({ consent: true, textVersion: "2020-01-01-texto-antigo" });
    for (const p of [none, old]) {
      await sync.enqueue([
        { kind: "trial_started", userId: p.id, tenantId: p.tenantId, key: syncKeys.trialStarted(p.tenantId, p.id) },
        { kind: "consent_given", userId: p.id, key: `consent:${randomUUID()}` },
      ]);
    }
    await sync.processDue(50);
    assert.deepEqual(fake.calls, []);
    const rows = await db.marketingSyncOutbox.findMany({ where: { userId: { in: [none.id, old.id] } } });
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.status === "sent" && r.action === "none" && r.contactEmail === null));
  });

  test("o consentimento é conferido outra vez no envio: dado e logo retirado, nada sai", async () => {
    const { fake, sync } = enabledSync();
    const p = await person();
    const given = await setConsent(p.id, true);
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: syncKeys.consent(given) }]);
    const withdrawn = await setConsent(p.id, false);
    await sync.enqueue([{ kind: "consent_withdrawn", userId: p.id, key: syncKeys.consent(withdrawn) }]);
    await sync.processDue(50);
    assert.deepEqual(fake.calls, []);
  });

  test("consentimento dado entra; retirado, o contacto sai da Brevo; fica no registo de comunicações", async () => {
    const { fake, sync } = enabledSync();
    const p = await person();
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: syncKeys.consent(await setConsent(p.id, true)) }]);
    await sync.processDue(50);
    assert.equal(fake.calls.length, 1);
    assert.deepEqual(fake.calls[0], {
      op: "upsert",
      contact: { email: p.email, firstName: "Ana", companyName: `Loja ${p.id.slice(0, 8)}`, plan: "TRIAL", subscriptionStatus: "trialing" },
    });

    await sync.enqueue([{ kind: "consent_withdrawn", userId: p.id, key: syncKeys.consent(await setConsent(p.id, false)) }]);
    await sync.processDue(50);
    assert.deepEqual(fake.calls[1], { op: "remove", email: p.email });
    // Depois de sair, o endereço deixa de ficar guardado na fila.
    assert.equal(await db.marketingSyncOutbox.count({ where: { userId: p.id, contactEmail: { not: null } } }), 0);

    const log = await db.communicationLog.findMany({ where: { userId: p.id }, orderBy: { occurredAt: "asc" } });
    assert.deepEqual(log.map((l) => [l.tool, l.purpose, l.kind, l.outcome]), [
      ["brevo", "commercial", "contact_upsert", "sent"],
      ["brevo", "commercial", "contact_remove", "sent"],
    ]);
    // Só de acrescentar.
    await assert.rejects(db.communicationLog.update({ where: { id: log[0].id }, data: { outcome: "failed" } }));
    await assert.rejects(db.communicationLog.delete({ where: { id: log[0].id } }));
  });

  test("a mesma mudança duas vezes dá uma só chamada", async () => {
    const { fake, sync } = enabledSync();
    const p = await person({ consent: true });
    const key = syncKeys.trialStarted(p.tenantId, p.id);
    assert.equal(await sync.enqueue([{ kind: "trial_started", userId: p.id, tenantId: p.tenantId, key }]), 1);
    assert.equal(await sync.enqueue([{ kind: "trial_started", userId: p.id, tenantId: p.tenantId, key }]), 0);
    await sync.processDue(50);
    assert.deepEqual(fake.calls.map((c) => c.op), ["upsert", "event"]);
    // Outra linha com os mesmos dados (ex.: o «sim» renovado): o contacto não é enviado outra vez.
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: `consent:${randomUUID()}` }]);
    await sync.processDue(50);
    assert.equal(fake.calls.length, 2);
  });

  test("falha passageira volta a ser tentada; o erro fica no registo, sem dados pessoais", async () => {
    const { fake, sync } = enabledSync();
    const p = await person({ consent: true });
    const { MarketingSyncError } = await import("../../src/modules/communications/marketing/contacts.ts");
    fake.failures.push(new MarketingSyncError("A Brevo respondeu 503."));
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: `consent:${randomUUID()}` }]);
    await sync.processDue(50);
    const row = await db.marketingSyncOutbox.findFirstOrThrow({ where: { userId: p.id } });
    assert.equal(row.status, "pending");
    assert.equal(row.lastError, "A Brevo respondeu 503.");
    assert.ok(row.nextAttemptAt > new Date());
    const failed = await db.communicationLog.findFirstOrThrow({ where: { userId: p.id } });
    assert.equal(failed.outcome, "failed");
  });

  test("conta eliminada: o contacto sai da Brevo pelo endereço com que lá ficou", async () => {
    const { fake, sync } = enabledSync();
    const p = await person({ consent: true });
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: `consent:${randomUUID()}` }]);
    await sync.processDue(50);
    await sync.enqueue([{ kind: "account_deleted", userId: p.id, key: syncKeys.accountDeleted(p.id) }]);
    await sync.processDue(50);
    assert.deepEqual(fake.calls.map((c) => c.op), ["upsert", "remove"]);
    assert.deepEqual(fake.calls[1], { op: "remove", email: p.email });
  });

  test("saída pela Brevo grava o «não» na app (origem brevo_webhook), uma só vez, e tira o contacto", async () => {
    const { fake, sync } = enabledSync();
    const p = await person({ consent: true });
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: `consent:${randomUUID()}` }]);
    await sync.processDue(50);

    const deps = { enabled: true, secret: SECRET, optOut: createBrevoOptOut(db, sync) };
    const request = () =>
      new Request("https://vninvoice.test/api/webhooks/brevo", {
        method: "POST",
        headers: { "content-type": "application/json", [BREVO_WEBHOOK_HEADER]: SECRET },
        body: JSON.stringify({ id: 1, camp_id: 12, email: p.email.toUpperCase(), event: "unsubscribe", list_id: [3] }),
      });
    assert.equal((await handleBrevoWebhook(request(), deps)).status, 200);
    assert.equal((await handleBrevoWebhook(request(), deps)).status, 200);

    const pref = await db.communicationPreference.findUniqueOrThrow({ where: { userId: p.id } });
    assert.equal(pref.commercial, false);
    const proofs = await db.consentEvent.findMany({ where: { userId: p.id, source: "brevo_webhook" } });
    assert.equal(proofs.length, 1);
    assert.equal(proofs[0].value, false);
    assert.equal(proofs[0].purpose, "commercial");
    assert.equal(proofs[0].ip, null);

    await sync.processDue(50);
    assert.deepEqual(fake.calls.map((c) => c.op), ["upsert", "remove"]);
  });

  test("webhook sem autenticação válida é recusado e não grava nada", async () => {
    const { sync } = enabledSync();
    const p = await person({ consent: true });
    const deps = { enabled: true, secret: SECRET, optOut: createBrevoOptOut(db, sync) };
    const attempts: Record<string, string>[] = [{}, { [BREVO_WEBHOOK_HEADER]: "x".repeat(48) }];
    for (const headers of attempts) {
      const res = await handleBrevoWebhook(
        new Request("https://vninvoice.test/api/webhooks/brevo", {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify({ email: p.email, event: "spam" }),
        }),
        deps,
      );
      assert.equal(res.status, 401);
    }
    assert.equal((await db.communicationPreference.findUniqueOrThrow({ where: { userId: p.id } })).commercial, true);
    assert.equal(await db.consentEvent.count({ where: { userId: p.id, source: "brevo_webhook" } }), 0);
  });

  test("o que vai para a Brevo não tem dados fiscais (cliente real, fetch falso)", async () => {
    const bodies: string[] = [];
    const fakeFetch = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      return new Response(null, { status: init?.method === "POST" && bodies.length === 1 ? 201 : 204 });
    }) as typeof fetch;
    const sync = createMarketingSync(db, createBrevoMarketingContacts({ apiKey: "chave-de-teste", listId: 7 }, fakeFetch), { enabled: true });
    const p = await person({ consent: true });
    await sync.enqueue([{ kind: "trial_started", userId: p.id, tenantId: p.tenantId, key: syncKeys.trialStarted(p.tenantId, p.id) }]);
    await sync.processDue(50);
    assert.equal(bodies.length, 2, "contacto e evento");
    const contact = JSON.parse(bodies[0]);
    assert.deepEqual(Object.keys(contact).sort(), ["attributes", "email", "listIds", "updateEnabled"]);
    assert.deepEqual(Object.keys(contact.attributes).sort(), ["COMPANY_NAME", "FIRSTNAME", "PLAN", "SUBSCRIPTION_STATUS"]);
    assert.deepEqual(JSON.parse(bodies[1]), { event_name: "trial_started", identifiers: { email_id: p.email } });
    const all = bodies.join("\n");
    assert.ok(!all.includes(TAX_ID.slice(0, 6)), "sem NIF");
    assert.ok(companyTaxIds.length > 0 && companyTaxIds.every((n) => !all.includes(n)), "sem NIF da empresa");
    assert.ok(!/nif|tax|amount|valor|document|factura|invoice/i.test(all), all);
    assert.ok(!all.includes("Maria"), "só o primeiro nome");
  });

  test("desligada: as mudanças esperam na fila e há zero chamadas à rede", async () => {
    assert.deepEqual(loadMarketingConfig({ BREVO_ENABLED: "false" }), { enabled: false });
    const sync = createMarketingSync(db, createDisabledMarketingContacts(), { enabled: false });
    const p = await person({ consent: true });
    await sync.enqueue([{ kind: "consent_given", userId: p.id, key: `consent:${randomUUID()}` }]);
    const before = fetchCalls;
    assert.deepEqual(await sync.processDue(50), { sent: 0, retried: 0, failed: 0 });
    const row = await db.marketingSyncOutbox.findFirstOrThrow({ where: { userId: p.id } });
    assert.equal(row.status, "pending");
    assert.equal(row.attempts, 0);
    const res = await handleBrevoWebhook(
      new Request("https://vninvoice.test/api/webhooks/brevo", {
        method: "POST",
        headers: { "content-type": "application/json", [BREVO_WEBHOOK_HEADER]: SECRET },
        body: JSON.stringify({ email: p.email, event: "unsubscribe" }),
      }),
      { enabled: false, secret: null, optOut: createBrevoOptOut(db, sync) },
    );
    assert.equal(res.status, 503);
    assert.equal(fetchCalls, before);
    assert.equal(await db.communicationLog.count({ where: { userId: p.id } }), 0);
    // Fecha a linha para os testes seguintes não a enviarem.
    await db.marketingSyncOutbox.update({ where: { id: row.id }, data: { status: "failed" } });
  });
});
