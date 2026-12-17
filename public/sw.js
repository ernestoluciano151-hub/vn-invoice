// Service worker do VN INVOICE: só notificações push (doc. 05 §11; guia oficial do Next.js, «Progressive
// Web Apps»). Não guarda páginas nem dados em cache. Servido com Cache-Control: no-cache (next.config.ts).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

/** Só caminhos da própria app; qualquer outra coisa abre o painel. */
function safePath(url) {
  return typeof url === "string" && /^\/app(\/[\w\-/]*)?$/.test(url) ? url : "/app/dashboard";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "VN INVOICE";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : undefined;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      icon: "/brand/vn-invoice-icon.png",
      tag,
      // Uma notificação nova com a etiqueta de outra ainda guardada substitui-a; sem renotify, o browser troca-a
      // em silêncio e a pessoa não a vê (diagnóstico de 07/12/2026). Com etiqueta vazia, renotify lança TypeError
      // (WHATWG Notifications API, «create a notification»; MDN, showNotification), por isso só com etiqueta.
      renotify: Boolean(tag),
      lang: "pt-AO",
      data: { url: safePath(data.url) },
    }),
  );
});

/** Chave pública VAPID (base64url) em bytes, para voltar a subscrever quando o browser não a devolve. */
function keyBytes(base64url) {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// O browser renovou (ou perdeu) a subscrição: sem isto, o servidor continuava a enviar para o endereço antigo,
// recebia 404/410 e a pessoa deixava de receber sem saber (revisão de 16/12/2026; W3C Push API,
// «pushsubscriptionchange»). O servidor só aceita a troca se o endereço antigo for da pessoa da sessão.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription || null;
      if (!old) return; // Sem o endereço antigo, não há como provar que o dispositivo era desta pessoa.
      let fresh = event.newSubscription || (await self.registration.pushManager.getSubscription());
      if (!fresh) {
        let key = old.options && old.options.applicationServerKey;
        if (!key) {
          const response = await fetch("/api/push/subscription", { credentials: "same-origin" });
          if (!response.ok) return;
          key = keyBytes((await response.json()).publicKey);
        }
        fresh = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      await fetch("/api/push/subscription", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldEndpoint: old.endpoint, subscription: fresh.toJSON() }),
      });
    })().catch(() => undefined),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Se a app já está aberta, usa essa janela em vez de abrir outra.
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.navigate(target).then((c) => (c ? c.focus() : self.clients.openWindow(target)));
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
