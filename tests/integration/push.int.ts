// Notificações push na base de testes (doc. 05 §11): lembretes dos rascunhos por empresa e papel, um por
// rascunho e no máximo um por dia, marketing dentro dos limites, subscrições expiradas apagadas, prova das
// escolhas e envios a dobrar impedidos pela base de dados. O remetente é falso (não há browser); o envio
// real, cifrado, está em tests/communications/push-sender.test.ts.
// npm run db:test:prepare && npm run test:integration
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { can, isTenantRole } from "../../src/modules/authorization/domain/permissions.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import type { PushMessage } from "../../src/modules/communications/push/domain/catalog.ts";
import { PUSH_TEXT_VERSION } from "../../src/modules/communications/push/domain/categories.ts";
import type { PushSubscriptionInput } from "../../src/modules/communications/push/domain/payload.ts";
import { DAY_MS, type PushGroup } from "../../src/modules/communications/push/domain/policy.ts";
import { createPushScheduler, MAX_DEVICE_FAILURES } from "../../src/modules/communications/push/scheduler.ts";
import { PushSendError, type PushSender } from "../../src/modules/communications/push/sender.ts";
import { REMOVAL_NOTICE_MS, REMOVAL_RETENTION_MS } from "../../src/modules/communications/push/domain/removal.ts";
import { createPushStore, endpointHash, MAX_DEVICES_PER_USER } from "../../src/modules/communications/push/store.ts";

const url = process.env.TEST_DATABASE_URL;
const canRemind = (role: string) => isTenantRole(role) && can(role, "invoice", "create");

class FakeSender implements PushSender {
  sent: { endpoint: string; payload: { title: string; body: string; url: string; tag: string }; group: PushGroup }[] = [];
  /** Respostas por endereço: "gone", "fail" ou nada (entregue). */
  behaviour = new Map<string, "gone" | "fail">();
  async send(subscription: PushSubscriptionInput, payload: string, group: PushGroup) {
    const b = this.behaviour.get(subscription.endpoint);
    if (b) throw new PushSendError(b, b === "gone", b === "gone" ? 410 : 503);
    this.sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload), group });
  }
}

const tip = (key: string): PushMessage => ({ key, category: "tips", title: `Dica ${key}`, body: "Uma dica.", url: "/app", approved: true });
const offer = (key: string): PushMessage => ({ key, category: "offers", title: `Oferta ${key}`, body: "Veja os planos.", url: "/app/subscription", approved: true });
const CATALOG = [tip("t1"), tip("t2"), tip("t3"), tip("t4"), offer("o1"), offer("o2")];

const endpoint = () => `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
const subscription = (e = endpoint()): PushSubscriptionInput => ({ endpoint: e, keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) } });

describe("notificações push", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let db: PrismaClient;
  let clock: Date;
  let sender: FakeSender;
  const now = () => clock;
  // 11:00 em Luanda: dentro das duas janelas.
  const DAY1 = new Date("2026-11-10T10:00:00Z");

  async function user(name: string) {
    const id = `push-${name}-${randomUUID()}`;
    await db.user.create({ data: { id, name, email: `${id}@exemplo.ao` } });
    return id;
  }
  async function tenant() {
    const id = `push-org-${randomUUID()}`;
    await db.organization.create({ data: { id, name: id, slug: id, createdAt: new Date() } });
    return id;
  }
  async function join(userId: string, organizationId: string, role: string) {
    await db.member.create({ data: { id: randomUUID(), organizationId, userId, role, createdAt: new Date() } });
  }
  /**
   * Rascunho com a última alteração na data dada. Só id, empresa e data importam ao lembrete; o registo leva
   * o mínimo que a guarda da tabela exige (as colunas iguais ao conteúdo).
   */
  async function draft(tenantId: string, updatedAt: Date) {
    const id = `push-doc-${randomUUID()}`;
    await db.document.create({ data: { tenantId, id, type: "invoice", status: "draft", data: { id, type: "invoice", status: "draft" } } });
    await db.$executeRaw`update document set updated_at = ${updatedAt} where tenant_id = ${tenantId} and id = ${id}`;
    return id;
  }
  async function wants(userId: string, prefs: { reminders?: boolean; tips?: boolean; offers?: boolean }, device = subscription()) {
    const store = createPushStore(db);
    await store.subscribe(userId, device, "Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile");
    await store.savePreferences(userId, { reminders: false, tips: false, offers: false, ...prefs }, null);
    return device;
  }
  const scheduler = () => createPushScheduler(db, sender, { now, canRemind, catalog: CATALOG });
  const to = (userId: string) => sender.sent.filter((s) => s.endpoint.length > 0 && sentTo.get(s.endpoint) === userId);
  const sentTo = new Map<string, string>();

  before(() => {
    db = createPrismaClient(url!);
  });
  beforeEach(async () => {
    sender = new FakeSender();
    clock = DAY1;
    // Cada teste começa sem preferências de outros testes (as subscrições e os utilizadores são novos).
    await db.pushPreference.deleteMany({ where: { userId: { startsWith: "push-" } } });
  });
  after(async () => {
    await db?.$disconnect();
  });

  async function setupUser(name: string, prefs: Parameters<typeof wants>[1]) {
    const id = await user(name);
    const device = await wants(id, prefs);
    sentTo.set(device.endpoint, id);
    return { id, device };
  }

  test("lembretes: só rascunhos parados das empresas da pessoa, só a quem pode facturar, um por rascunho", async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const owner = await setupUser("dono", { reminders: true });
    const accountant = await setupUser("contabilista", { reminders: true });
    const other = await setupUser("outra", { reminders: true });
    await join(owner.id, t1, "owner");
    await join(accountant.id, t1, "accountant");
    await join(other.id, t2, "owner");
    await draft(t1, new Date(DAY1.getTime() - 2 * DAY_MS));
    await draft(t1, new Date(DAY1.getTime() - 3 * DAY_MS));
    await draft(t1, new Date(DAY1.getTime() - 60 * 60_000)); // mexido há 1 hora: ainda não
    await draft(t2, new Date(DAY1.getTime() - 40 * DAY_MS)); // esquecido há 40 dias: já não

    await scheduler().tick();
    assert.equal(to(owner.id).length, 1);
    assert.deepEqual(to(owner.id)[0].payload, { title: "Facturas por terminar", body: "Tem 2 rascunhos à espera. Quer terminá-los agora?", url: "/app/invoices", tag: "drafts" });
    assert.equal(to(owner.id)[0].group, "reminders");
    assert.equal(to(accountant.id).length, 0, "o contabilista não cria facturas");
    assert.equal(to(other.id).length, 0, "nada da outra empresa, nem rascunhos com mais de 30 dias");

    // Mais tarde no mesmo dia: a vaga do dia já foi usada e os rascunhos já foram lembrados.
    clock = new Date(DAY1.getTime() + 3 * 60 * 60_000);
    await scheduler().tick();
    assert.equal(to(owner.id).length, 1);

    // No dia seguinte, o rascunho de há 1 hora já está parado há mais de 24: merece o seu lembrete, só ele.
    clock = new Date(DAY1.getTime() + DAY_MS);
    await scheduler().tick();
    assert.equal(to(owner.id).length, 2);
    assert.equal(to(owner.id)[1].payload.body, "Tem um rascunho à espera. Termine-o quando puder.");

    // Depois disso, os mesmos rascunhos não voltam a ser lembrados.
    clock = new Date(DAY1.getTime() + 2 * DAY_MS);
    await scheduler().tick();
    assert.equal(to(owner.id).length, 2);
  });

  test("fora das horas não sai nada; dentro, a vaga diária impede um segundo envio no mesmo dia", async () => {
    const t = await tenant();
    const u = await setupUser("horas", { reminders: true, tips: true });
    await join(u.id, t, "operator");
    await draft(t, new Date(DAY1.getTime() - 2 * DAY_MS));

    clock = new Date("2026-11-10T21:30:00Z"); // 22:30 em Luanda
    assert.deepEqual(await scheduler().tick(), { sent: 0, no_device: 0, already_sent: 0, failed: 0 });
    assert.equal(to(u.id).length, 0);

    clock = new Date("2026-11-11T07:30:00Z"); // 08:30: lembretes sim, marketing ainda não
    await scheduler().tick();
    assert.deepEqual(to(u.id).map((s) => s.payload.tag), ["drafts"]);
    clock = new Date("2026-11-11T09:30:00Z"); // 10:30: agora a dica
    await scheduler().tick();
    clock = new Date("2026-11-11T15:00:00Z");
    await scheduler().tick();
    assert.deepEqual(to(u.id).map((s) => s.payload.tag), ["drafts", "tips"]);
  });

  test("marketing: uma por dia, três por semana, ofertas uma por semana, sem repetir mensagens", async () => {
    const u = await setupUser("marketing", { tips: true, offers: true });
    for (let day = 0; day < 7; day++) {
      clock = new Date(DAY1.getTime() + day * DAY_MS);
      await scheduler().tick();
      await scheduler().tick();
    }
    const got = to(u.id);
    assert.equal(got.length, 3, "três na semana");
    assert.deepEqual(got.map((s) => s.payload.tag), ["tips", "offers", "tips"]);
    assert.deepEqual(got.map((s) => s.payload.title), ["Dica t1", "Oferta o1", "Dica t2"]);
    assert.ok(got.every((s) => s.group === "marketing"));
    // Oito dias depois do primeiro, a janela da semana já deixou sair outra.
    clock = new Date(DAY1.getTime() + 8 * DAY_MS);
    await scheduler().tick();
    assert.equal(to(u.id).length, 4);
  });

  test("só lembretes escolhidos: nada de marketing; nada escolhido: nada", async () => {
    const onlyReminders = await setupUser("so-lembretes", { reminders: true });
    const nothing = await setupUser("nada", {});
    await scheduler().tick();
    assert.equal(to(onlyReminders.id).length, 0);
    assert.equal(to(nothing.id).length, 0);
  });

  test("dispositivos: o expirado (410) é apagado, o que falha muitas vezes também; sem entrega, a vaga fica livre", async () => {
    const u = await setupUser("dispositivos", { tips: true });
    const second = subscription();
    await createPushStore(db).subscribe(u.id, second, null);
    sentTo.set(second.endpoint, u.id);
    sender.behaviour.set(u.device.endpoint, "gone");

    await scheduler().tick();
    assert.equal(to(u.id).length, 1, "chegou ao outro dispositivo");
    assert.equal(await db.pushSubscription.count({ where: { endpoint: u.device.endpoint } }), 0, "o expirado saiu");
    const expired = await db.pushSubscriptionRemoval.findMany({ where: { userId: u.id } });
    assert.deepEqual(
      expired.map((r) => [r.reason, r.statusCode, r.endpointHash, r.deviceLabel, r.createdAt.getTime()]),
      [["expired", 410, endpointHash(u.device.endpoint), "Chrome no Android", DAY1.getTime()]],
      "fica o motivo, só com o resumo do endereço",
    );

    // Agora o que resta falha sempre: sem entrega, a vaga do dia volta a ficar livre e tenta-se de novo.
    sender.behaviour.set(second.endpoint, "fail");
    clock = new Date(DAY1.getTime() + DAY_MS);
    await scheduler().tick();
    assert.equal(await db.pushDelivery.count({ where: { userId: u.id, slot: "marketing:2026-11-11" } }), 0);
    await db.pushSubscription.update({ where: { endpoint: second.endpoint }, data: { failures: MAX_DEVICE_FAILURES - 1 } });
    await scheduler().tick();
    assert.equal(await db.pushSubscription.count({ where: { userId: u.id } }), 0, "ao fim de tantas falhas seguidas, sai");
    const failed = await db.pushSubscriptionRemoval.findFirstOrThrow({ where: { userId: u.id, reason: "failures" } });
    assert.equal(failed.statusCode, 503);
    assert.equal(failed.endpointHash, endpointHash(second.endpoint));
  });

  test("renovação pelo browser (pushsubscriptionchange): troca só o que é da pessoa; desligado pela pessoa não volta", async () => {
    const store = createPushStore(db, now);
    const [a, b] = [await user("renova-a"), await user("renova-b")];
    const first = subscription();
    await store.subscribe(a, first, null);

    // Registado em nome dela: o endereço novo fica no lugar do antigo, e o antigo sai como «replaced».
    const second = subscription();
    assert.equal(await store.replace(a, first.endpoint, second, null), true);
    assert.deepEqual((await store.devices(a)).map((d) => d.endpoint), [second.endpoint]);
    assert.equal((await db.pushSubscriptionRemoval.findFirstOrThrow({ where: { userId: a } })).reason, "replaced");

    // Outra pessoa não troca o dispositivo de a.
    assert.equal(await store.replace(b, second.endpoint, subscription(), null), false);
    assert.equal(await db.pushSubscription.count({ where: { userId: a } }), 1);

    // Expirado (410) há pouco: o browser pode renovar. Passados 30 dias, já não.
    sender.behaviour.set(second.endpoint, "gone");
    await createPushScheduler(db, sender, { now, canRemind }).sendTest(a);
    assert.equal(await db.pushSubscription.count({ where: { userId: a } }), 0);
    assert.deepEqual((await store.recentRemovals(a)).map((r) => [r.endpointHash, r.reason]), [[endpointHash(second.endpoint), "expired"]]);
    const third = subscription();
    assert.equal(await store.replace(b, second.endpoint, third, null), false, "nem depois de expirar, outra pessoa");
    assert.equal(await store.replace(a, second.endpoint, third, null), true);
    assert.deepEqual((await store.devices(a)).map((d) => d.endpoint), [third.endpoint]);

    // A pessoa desligou o dispositivo: não volta sozinho.
    await store.unsubscribe(a, third.endpoint);
    assert.equal(await store.replace(a, third.endpoint, subscription(), null), false);
    assert.equal(await db.pushSubscription.count({ where: { userId: a } }), 0);
    assert.deepEqual(await store.recentRemovals(a).then((r) => r.map((x) => x.reason)), ["expired"], "o desligado pela pessoa não aparece como aviso");

    // Expirado há mais de 30 dias: já não se troca e o aviso desaparece.
    const later = new Date(clock.getTime() + REMOVAL_NOTICE_MS + 1);
    const lateStore = createPushStore(db, () => later);
    assert.equal(await lateStore.replace(a, second.endpoint, subscription(), null), false);
    assert.deepEqual(await lateStore.recentRemovals(a), []);
  });

  test("motivos de saída: desligado pela pessoa, acima do máximo, outra conta; e apagam-se ao fim de 90 dias", async () => {
    const store = createPushStore(db, now);
    const [a, b] = [await user("motivos-a"), await user("motivos-b")];
    const shared = subscription();
    await store.subscribe(a, shared, null);
    await store.subscribe(b, shared, null);
    const reasons = async (id: string) => (await db.pushSubscriptionRemoval.findMany({ where: { userId: id }, orderBy: { createdAt: "asc" } })).map((r) => r.reason);
    assert.deepEqual(await reasons(a), ["moved"]);
    await store.unsubscribe(b, shared.endpoint);
    assert.deepEqual(await reasons(b), ["user"]);
    for (let i = 0; i < MAX_DEVICES_PER_USER + 2; i++) await store.subscribe(a, subscription(), null);
    assert.deepEqual((await reasons(a)).filter((r) => r === "limit").length, 2);

    // Nenhum registo guarda o endereço.
    const rows = await db.pushSubscriptionRemoval.findMany({ where: { userId: { in: [a, b] } } });
    assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.endpointHash)));
    await assert.rejects(db.pushSubscriptionRemoval.create({ data: { userId: a, endpointHash: shared.endpoint, deviceLabel: "x", reason: "user" } }), "a base recusa um endereço em claro");
    await assert.rejects(db.pushSubscriptionRemoval.create({ data: { userId: a, endpointHash: "a".repeat(64), deviceLabel: "x", reason: "outro" } }), "e motivos fora da lista");

    // Uma volta da tarefa apaga os motivos com mais de 90 dias.
    await db.pushSubscriptionRemoval.updateMany({ where: { userId: b }, data: { createdAt: new Date(DAY1.getTime() - REMOVAL_RETENTION_MS - 1) } });
    await scheduler().tick();
    assert.deepEqual(await reasons(b), []);
    assert.ok((await reasons(a)).length > 0, "os recentes ficam");
  });

  test("dois processos ao mesmo tempo não enviam a dobrar", async () => {
    const u = await setupUser("concorrencia", { tips: true });
    await Promise.all([scheduler().tick(), scheduler().tick(), scheduler().tick()]);
    assert.equal(to(u.id).length, 1);
    assert.equal(await db.pushDelivery.count({ where: { userId: u.id } }), 1);
  });

  test("teste pedido pela pessoa: chega a todos os dispositivos, no máximo um por minuto", async () => {
    const u = await setupUser("teste", {});
    assert.equal(await scheduler().sendTest(u.id), "sent");
    assert.equal(await scheduler().sendTest(u.id), "already_sent");
    clock = new Date(DAY1.getTime() + 61_000);
    assert.equal(await scheduler().sendTest(u.id), "sent");
    assert.equal(to(u.id).length, 2);
    const nobody = await user("sem-dispositivo");
    assert.equal(await scheduler().sendTest(nobody), "no_device");
  });

  test("escolhas provadas com a versão do texto, só as que mudam", async () => {
    const id = await user("prova");
    const store = createPushStore(db);
    await store.savePreferences(id, { reminders: true, tips: false, offers: false }, "ip-hash");
    await store.savePreferences(id, { reminders: true, tips: true, offers: false }, "ip-hash");
    const events = await db.consentEvent.findMany({ where: { userId: id }, orderBy: { occurredAt: "asc" } });
    assert.deepEqual(
      events.map((e) => [e.purpose, e.value]),
      [["push_reminders", true], ["push_tips", false], ["push_offers", false], ["push_tips", true]],
    );
    assert.ok(events.every((e) => e.textVersion === PUSH_TEXT_VERSION && e.source === "preferences" && e.ip === "ip-hash"));
    assert.deepEqual(await store.preferences(id), { reminders: true, tips: true, offers: false });
  });

  test("subscrições: o mesmo browser passa para quem entrou por último; cada pessoa só apaga as suas; há um máximo", async () => {
    const store = createPushStore(db);
    const [a, b] = [await user("a"), await user("b")];
    const shared = subscription();
    await store.subscribe(a, shared, null);
    await store.subscribe(b, shared, "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36 Edg/130.0");
    assert.equal(await db.pushSubscription.count({ where: { endpoint: shared.endpoint } }), 1);
    const row = await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: shared.endpoint } });
    assert.equal(row.userId, b);
    assert.equal(row.deviceLabel, "Edge no Windows");

    assert.equal(await store.unsubscribe(a, shared.endpoint), false, "a não apaga o dispositivo de b");
    assert.equal(await store.removeDevice(a, row.id), false);
    assert.equal(await store.removeDevice(b, row.id), true);

    for (let i = 0; i < MAX_DEVICES_PER_USER + 3; i++) await store.subscribe(a, subscription(), null);
    assert.equal(await db.pushSubscription.count({ where: { userId: a } }), MAX_DEVICES_PER_USER);
  });
});
