// Notificações push (doc. 05 §11): escolhas, horas de Luanda, limites, lembretes dos rascunhos, catálogo,
// segurança do conteúdo e das subscrições, configuração.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCsp } from "../../src/lib/security/csp.ts";
import { FILE_SECRETS } from "../../src/lib/server/secret-files.ts";
import { loadPushConfig, publicPush } from "../../src/modules/communications/push/config.ts";
import { draftReminderMessage, nextMessage, PUSH_CATALOG, type PushMessage } from "../../src/modules/communications/push/domain/catalog.ts";
import { changedCategories, DEFAULT_PUSH_CHOICES, parsePushChoices, PUSH_CONSENT_PURPOSE } from "../../src/modules/communications/push/domain/categories.ts";
import { buildPayload, deviceLabel, isAppPath, parseSubscription, UnsafePushPayloadError } from "../../src/modules/communications/push/domain/payload.ts";
import {
  dailySlot,
  DAY_MS,
  draftReminderKey,
  draftsToRemind,
  luandaDate,
  marketingAllowed,
  nextMarketingCategory,
  withinSendWindow,
  type SentRecord,
} from "../../src/modules/communications/push/domain/policy.ts";

const at = (iso: string) => new Date(iso);
const P256DH = "B" + "A".repeat(86);
const AUTH = "A".repeat(22);

test("escolhas: só um true explícito conta; por omissão só os lembretes; finalidades próprias do push", () => {
  assert.deepEqual(parsePushChoices({ reminders: "true", tips: 1, offers: true }), { reminders: false, tips: false, offers: true });
  assert.deepEqual(parsePushChoices(null), { reminders: false, tips: false, offers: false });
  assert.deepEqual(DEFAULT_PUSH_CHOICES, { reminders: true, tips: false, offers: false });
  assert.deepEqual(changedCategories({ reminders: true, tips: true, offers: false }, { reminders: true, tips: false, offers: false }), ["tips"]);
  assert.deepEqual(changedCategories({ reminders: false, tips: false, offers: false }, undefined), ["reminders", "tips", "offers"]);
  assert.ok(Object.values(PUSH_CONSENT_PURPOSE).every((p) => p.startsWith("push_")));
});

test("horas de Luanda (UTC+1): ninguém é acordado e o marketing fica pelo meio do dia", () => {
  assert.equal(withinSendWindow("reminders", at("2026-11-03T06:59:00Z")), false); // 07:59 em Luanda
  assert.equal(withinSendWindow("reminders", at("2026-11-03T07:00:00Z")), true); // 08:00
  assert.equal(withinSendWindow("reminders", at("2026-11-03T19:59:00Z")), true); // 20:59
  assert.equal(withinSendWindow("reminders", at("2026-11-03T20:00:00Z")), false); // 21:00
  assert.equal(withinSendWindow("marketing", at("2026-11-03T08:59:00Z")), false); // 09:59
  assert.equal(withinSendWindow("marketing", at("2026-11-03T09:00:00Z")), true); // 10:00
  assert.equal(withinSendWindow("marketing", at("2026-11-03T18:00:00Z")), false); // 19:00
  // A vaga diária segue o dia de Luanda, não o de UTC.
  assert.equal(luandaDate(at("2026-11-03T23:30:00Z")), "2026-11-04");
  assert.equal(dailySlot("marketing", at("2026-11-03T23:30:00Z")), "marketing:2026-11-04");
});

test("marketing: no máximo 3 por semana e ofertas no máximo 1; a categoria seguinte é a mais esquecida", () => {
  const now = at("2026-11-10T11:00:00Z");
  const daysAgo = (n: number, category: SentRecord["category"]): SentRecord => ({ category, at: new Date(now.getTime() - n * DAY_MS) });
  assert.equal(marketingAllowed("tips", [daysAgo(1, "tips"), daysAgo(2, "tips")], now), true);
  assert.equal(marketingAllowed("tips", [daysAgo(1, "tips"), daysAgo(2, "tips"), daysAgo(3, "offers")], now), false);
  // Lembretes não contam para o limite do marketing; e o que tem mais de 7 dias já não conta.
  assert.equal(marketingAllowed("tips", [daysAgo(1, "reminders"), daysAgo(2, "reminders"), daysAgo(3, "reminders"), daysAgo(8, "tips")], now), true);
  assert.equal(marketingAllowed("offers", [daysAgo(6, "offers")], now), false);
  assert.equal(marketingAllowed("tips", [daysAgo(6, "offers")], now), true);

  assert.equal(nextMarketingCategory({ tips: true, offers: true }, [], now), "tips");
  assert.equal(nextMarketingCategory({ tips: true, offers: true }, [daysAgo(1, "tips")], now), "offers");
  assert.equal(nextMarketingCategory({ tips: true, offers: true }, [daysAgo(1, "tips"), daysAgo(9, "offers")], now), "offers");
  assert.equal(nextMarketingCategory({ tips: false, offers: true }, [daysAgo(2, "offers")], now), null);
  assert.equal(nextMarketingCategory({ tips: false, offers: false }, [], now), null);
});

test("rascunhos: parados há mais de 24 horas, com menos de 30 dias, um lembrete por versão", () => {
  const now = at("2026-11-10T10:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const fresh = { tenantId: "t1", id: "d1", updatedAt: ago(23 * 60 * 60_000) };
  const idle = { tenantId: "t1", id: "d2", updatedAt: ago(2 * DAY_MS) };
  const old = { tenantId: "t1", id: "d3", updatedAt: ago(31 * DAY_MS) };
  assert.deepEqual(draftsToRemind([fresh, idle, old], new Set(), now), [idle]);
  assert.deepEqual(draftsToRemind([idle], new Set([draftReminderKey(idle)]), now), []);
  // Mexido depois do lembrete e parado de novo: é outra versão, merece outro.
  const edited = { ...idle, updatedAt: ago(DAY_MS + 60_000) };
  assert.deepEqual(draftsToRemind([edited], new Set([draftReminderKey(idle)]), now), [edited]);
});

test("catálogo: chaves únicas, conteúdo seguro, sem impostos nem preços, só caminhos da app", () => {
  const keys = PUSH_CATALOG.map((m) => m.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const m of PUSH_CATALOG) {
    assert.doesNotThrow(() => buildPayload({ title: m.title, body: m.body, url: m.url, tag: m.category }), m.key);
    assert.ok(isAppPath(m.url), m.key);
    assert.doesNotMatch(`${m.title} ${m.body}`, /\b(IVA|imposto|taxa|retenç|AGT|prazo legal|obrigatóri|certificad|homologad)/i, m.key);
    assert.doesNotMatch(`${m.title} ${m.body}`, /\b(Kz|AOA|kwanza)\b|\d{3,}|%|desconto/i, m.key);
    assert.doesNotMatch(`${m.title} ${m.body}`, /—/, `${m.key}: sem travessões`);
    assert.match(m.title, /\p{Extended_Pictographic}/u, `${m.key}: o marketing leva emoji`);
  }
  assert.ok(PUSH_CATALOG.some((m) => m.category === "tips") && PUSH_CATALOG.some((m) => m.category === "offers"));
});

test("a mensagem seguinte: só as aprovadas, primeiro as nunca recebidas, depois a mais antiga", () => {
  const msg = (key: string, approved = true): PushMessage => ({ key, category: "tips", title: key, body: "texto", url: "/app", approved });
  const catalog = [msg("a"), msg("b", false), msg("c")];
  assert.equal(nextMessage("tips", new Map(), catalog)?.key, "a");
  assert.equal(nextMessage("tips", new Map([["a", at("2026-11-01T10:00:00Z")]]), catalog)?.key, "c");
  const both = new Map([["a", at("2026-11-02T10:00:00Z")], ["c", at("2026-11-01T10:00:00Z")]]);
  assert.equal(nextMessage("tips", both, catalog)?.key, "c");
  assert.equal(nextMessage("offers", new Map(), catalog), null);
  assert.equal(nextMessage("tips", new Map(), [msg("x", false)]), null);
});

test("o lembrete dos rascunhos só leva a contagem", () => {
  assert.equal(draftReminderMessage(1).body, "Tem um rascunho à espera. Termine-o quando puder.");
  assert.doesNotMatch(JSON.stringify(draftReminderMessage(3)), /\p{Extended_Pictographic}/u, "o lembrete da conta fica sóbrio");
  assert.equal(draftReminderMessage(4).body, "Tem 4 rascunhos à espera. Quer terminá-los agora?");
  assert.doesNotThrow(() => buildPayload({ ...draftReminderMessage(99), tag: "drafts" }));
});

test("conteúdo: recusa NIF, números de documento, valores, textos longos e destinos fora da app", () => {
  const ok = { title: "Olá", body: "Uma dica.", url: "/app/invoices", tag: "tips" };
  assert.deepEqual(JSON.parse(buildPayload(ok)), ok);
  for (const bad of [
    { ...ok, body: "Cliente com NIF 5002174308" },
    { ...ok, body: "A FT 2026/12 está por pagar" },
    { ...ok, body: "Recebeu 150 000,00 hoje" },
    { ...ok, title: "x".repeat(61) },
    { ...ok, body: "x".repeat(161) },
    { ...ok, title: "" },
    { ...ok, url: "https://exemplo.com" },
    { ...ok, url: "//exemplo.com/app" },
    { ...ok, url: "/app/../../etc" },
    { ...ok, url: "javascript:alert(1)" },
  ]) {
    assert.throws(() => buildPayload(bad), UnsafePushPayloadError, JSON.stringify(bad));
  }
});

test("subscrições: só serviços de push dos browsers, em https, com chaves no formato certo", () => {
  const sub = (endpoint: string, p256dh = P256DH, auth = AUTH) => ({ endpoint, keys: { p256dh, auth } });
  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGx",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ]) {
    assert.ok(parseSubscription(sub(endpoint)), endpoint);
  }
  for (const endpoint of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "https://localhost/push",
    "https://127.0.0.1/push",
    "https://169.254.169.254/latest",
    "https://fcm.googleapis.com.evil.ao/x",
    "https://evilpush.apple.com.ao/x",
    "nada",
  ]) {
    assert.equal(parseSubscription(sub(endpoint)), null, endpoint);
  }
  assert.equal(parseSubscription(sub("https://fcm.googleapis.com/x", "curta")), null);
  assert.equal(parseSubscription(sub("https://fcm.googleapis.com/x", P256DH, "x")), null);
  assert.equal(parseSubscription({ endpoint: "https://fcm.googleapis.com/x" }), null);
  assert.equal(parseSubscription("texto"), null);
});

test("nome do dispositivo sem guardar o user agent inteiro", () => {
  assert.equal(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36"), "Chrome no Android");
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "Safari no iPhone ou iPad");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0"), "Edge no Windows");
  assert.equal(deviceLabel(null), "Browser");
});

test("configuração: desligada por omissão; ligada exige chaves e contacto válidos; só a pública sai", () => {
  assert.deepEqual(loadPushConfig({}), { enabled: false });
  assert.equal(publicPush(loadPushConfig({})), null);
  const env = { PUSH_ENABLED: "true", VAPID_PUBLIC_KEY: "B" + "a".repeat(86), VAPID_PRIVATE_KEY: "k".repeat(43), VAPID_SUBJECT: "https://vninvoice.co.ao" };
  const config = loadPushConfig(env);
  assert.equal(config.enabled, true);
  assert.deepEqual(publicPush(config), { publicKey: env.VAPID_PUBLIC_KEY });
  assert.throws(() => loadPushConfig({ ...env, VAPID_PRIVATE_KEY: "" }), /VAPID_PRIVATE_KEY/);
  assert.throws(() => loadPushConfig({ ...env, VAPID_PUBLIC_KEY: "x" }), /VAPID_PUBLIC_KEY/);
  assert.throws(() => loadPushConfig({ ...env, VAPID_SUBJECT: "http://x" }), /VAPID_SUBJECT/);
  assert.equal(loadPushConfig({ ...env, VAPID_SUBJECT: "mailto:suporte@vninvoice.co.ao" }).enabled, true);
});

test("a chave privada VAPID pode vir de ficheiro e a CSP deixa registar o service worker", () => {
  assert.ok(FILE_SECRETS.includes("VAPID_PRIVATE_KEY"));
  const csp = buildCsp({ nonce: "n", dev: false });
  assert.match(csp, /worker-src 'self'/);
  assert.match(csp, /manifest-src 'self'/);
});
