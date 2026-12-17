// Notificações push, revisão de 16/12/2026: quando o browser pode trocar o endereço antigo pelo novo
// (pushsubscriptionchange), o pedido que o service worker faz e os avisos da página da conta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canReplaceSubscription, REMOVAL_NOTICE_MS, REMOVAL_REASONS, removalNotice } from "../../src/modules/communications/push/domain/removal.ts";
import { checkResubscribeRequest, parseResubscribeBody } from "../../src/modules/communications/push/domain/resubscribe.ts";

const now = new Date("2026-12-16T10:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

test("troca: o dispositivo registado em nome da pessoa, ou saído há pouco por expirar ou falhar", () => {
  assert.equal(canReplaceSubscription({ registeredTo: "u1", userId: "u1", lastRemoval: null, now }), true);
  assert.equal(canReplaceSubscription({ registeredTo: "u2", userId: "u1", lastRemoval: null, now }), false, "de outra pessoa");
  assert.equal(canReplaceSubscription({ registeredTo: null, userId: "u1", lastRemoval: null, now }), false, "sem prova");
  for (const reason of ["expired", "failures"] as const) {
    assert.equal(canReplaceSubscription({ registeredTo: null, userId: "u1", lastRemoval: { reason, at: ago(60_000) }, now }), true, reason);
    assert.equal(canReplaceSubscription({ registeredTo: null, userId: "u1", lastRemoval: { reason, at: ago(REMOVAL_NOTICE_MS) }, now }), false, `${reason} antigo`);
  }
  for (const reason of ["user", "limit", "replaced", "moved"] as const) {
    assert.equal(canReplaceSubscription({ registeredTo: null, userId: "u1", lastRemoval: { reason, at: ago(60_000) }, now }), false, `${reason} não volta sozinho`);
  }
});

test("avisos da página da conta: um texto por motivo, sem travessões", () => {
  for (const reason of REMOVAL_REASONS) {
    const text = removalNotice(reason);
    assert.ok(text.length > 10);
    assert.doesNotMatch(text, /[–—]/);
  }
  assert.match(removalNotice("expired"), /browser/);
});

const request = (headers: Record<string, string>, method = "POST") => ({
  method,
  url: "https://vninvoice.co.ao/api/push/subscription",
  headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
});
const json = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "https://vninvoice.co.ao" };

test("pedido do service worker: só do próprio site, com sessão e em JSON", () => {
  assert.deepEqual(checkResubscribeRequest(request(json), true), { ok: true });
  assert.equal(checkResubscribeRequest(request(json, "PUT"), true).ok, false);
  assert.deepEqual(checkResubscribeRequest(request({ ...json, "sec-fetch-site": "cross-site" }), true), { ok: false, status: 403, error: "cross_site" });
  assert.deepEqual(checkResubscribeRequest(request({ ...json, origin: "https://outro.ao" }), true), { ok: false, status: 403, error: "cross_site" });
  assert.deepEqual(checkResubscribeRequest(request(json), false), { ok: false, status: 401, error: "unauthenticated" });
  assert.deepEqual(checkResubscribeRequest(request({ ...json, "content-type": "text/plain" }), true), { ok: false, status: 415, error: "unsupported_media_type" });
});

test("corpo: endereço antigo de um serviço de push conhecido e subscrição nova válida", () => {
  const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/novo", keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) } };
  const oldEndpoint = "https://fcm.googleapis.com/fcm/send/antigo";
  assert.deepEqual(parseResubscribeBody({ oldEndpoint, subscription }), { oldEndpoint, subscription });
  assert.equal(parseResubscribeBody({ oldEndpoint: "http://127.0.0.1/interno", subscription }), null, "servidor interno");
  assert.equal(parseResubscribeBody({ oldEndpoint, subscription: { ...subscription, endpoint: "https://exemplo.ao/x" } }), null);
  assert.equal(parseResubscribeBody({ subscription }), null);
  assert.equal(parseResubscribeBody(null), null);
});
