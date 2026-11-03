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
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      icon: "/brand/vn-invoice-icon.png",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      lang: "pt-AO",
      data: { url: safePath(data.url) },
    }),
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
