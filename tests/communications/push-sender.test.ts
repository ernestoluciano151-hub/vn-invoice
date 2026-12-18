// Remetente das notificações push: o pedido sai cifrado (aes128gcm, RFC 8291) e assinado (VAPID, RFC 8292)
// para o endereço do browser. O «browser» aqui é um par de chaves gerado no teste: decifra o corpo com a
// biblioteca de referência (http_ece, a mesma que o web-push usa) e confirma que a mensagem chega igual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import webpush from "web-push";
import { createWebPushSender, PushSendError } from "../../src/modules/communications/push/sender.ts";

const ece = createRequire(import.meta.url)("http_ece") as {
  decrypt(body: Buffer, params: { version: string; privateKey: ReturnType<typeof createECDH>; authSecret: string }): Buffer;
};

const vapid = { ...webpush.generateVAPIDKeys(), subject: "https://vninvoice.co.ao" };

function browser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16).toString("base64url");
  return { ecdh, subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: ecdh.getPublicKey("base64url"), auth } } };
}

type Captured = { url: string; init: RequestInit };

function fakeFetch(status: number, captured: Captured[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return new Response(null, { status });
  }) as typeof fetch;
}

test("a mensagem chega cifrada, decifra-se só com as chaves do browser e leva a assinatura VAPID", async () => {
  const { ecdh, subscription } = browser();
  const captured: Captured[] = [];
  const payload = JSON.stringify({ title: "Facturas por terminar", body: "Tem 2 rascunhos à espera.", url: "/app/invoices", tag: "drafts" });
  await createWebPushSender(vapid, fakeFetch(201, captured)).send(subscription, payload, "reminders");

  assert.equal(captured.length, 1);
  const { url, init } = captured[0];
  assert.equal(url, subscription.endpoint);
  const headers = init.headers as Record<string, string>;
  assert.equal(headers["Content-Encoding"], "aes128gcm");
  assert.equal(headers.TTL, String(12 * 60 * 60));
  assert.equal(headers.Urgency, "normal");
  assert.equal(headers.Topic, "reminders");
  assert.match(headers.Authorization, new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`));

  const body = Buffer.from(init.body as Uint8Array);
  assert.ok(!body.toString("utf8").includes("rascunhos"), "o corpo não vai em claro");
  const decrypted = ece.decrypt(body, { version: "aes128gcm", privateKey: ecdh, authSecret: subscription.keys.auth }).toString("utf8");
  assert.equal(decrypted, payload);

  // Outro browser (outras chaves) não consegue ler.
  assert.throws(() => ece.decrypt(body, { version: "aes128gcm", privateKey: browser().ecdh, authSecret: subscription.keys.auth }));
});

test("marketing sai com urgência normal (como os lembretes) e prazo mais curto", async () => {
  // «low» só chega com o dispositivo na corrente ou em Wi-Fi (RFC 8030 §5.3): revisão de 16/12/2026.
  const captured: Captured[] = [];
  await createWebPushSender(vapid, fakeFetch(201, captured)).send(browser().subscription, "{}", "marketing");
  const headers = captured[0].init.headers as Record<string, string>;
  assert.equal(headers.Urgency, "normal");
  assert.equal(headers.TTL, String(6 * 60 * 60));
});

test("404 e 410 dizem que a subscrição expirou; o resto tenta-se de novo", async () => {
  const { subscription } = browser();
  for (const status of [404, 410]) {
    await assert.rejects(createWebPushSender(vapid, fakeFetch(status)).send(subscription, "{}", "reminders"), (e: unknown) => e instanceof PushSendError && e.gone && e.status === status);
  }
  for (const status of [400, 413, 429, 500, 503]) {
    await assert.rejects(createWebPushSender(vapid, fakeFetch(status)).send(subscription, "{}", "reminders"), (e: unknown) => e instanceof PushSendError && !e.gone && e.status === status);
  }
  const offline = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  await assert.rejects(createWebPushSender(vapid, offline).send(subscription, "{}", "reminders"), (e: unknown) => e instanceof PushSendError && !e.gone && e.status === null);
});
