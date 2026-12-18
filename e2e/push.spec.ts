// Notificações push no browser (doc. 05 §11): a secção de «A minha conta», o service worker registado sob a
// CSP e a notificação que ele mostra quando chega uma mensagem. A mensagem é entregue ao service worker pelo
// protocolo de depuração do Chromium (ServiceWorker.deliverPushMessage), porque um browser automatizado não
// consegue subscrever o serviço de push da Google («Registration failed - permission denied»). A cifragem e a
// assinatura do envio real estão provadas em tests/communications/push-sender.test.ts; a entrega pela Google
// verifica-se à mão num Chrome normal (docs/consolidacao/05 §11).
// npm run test:e2e (base descartável dos e2e; push ligado no .env.local).
import { expect, test } from "@playwright/test";
import { canRun, newTestAccount, registerWithCompany, removeTestAccount } from "./helpers.ts";

// O Chromium mínimo sem interface (o de omissão nos e2e) recusa sempre as notificações; o completo não.
test.use({ channel: "chromium" });

test.describe("notificações push", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  test.skip(process.env.PUSH_ENABLED !== "true", "push desligado no .env.local");
  const account = newTestAccount("e2e-push");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("secção da conta, service worker sob a CSP e notificação mostrada só com caminhos da app", async ({ page, context, baseURL, playwright }) => {
    await context.grantPermissions(["notifications"]);
    const violations: string[] = [];
    page.on("console", (m) => /Content Security Policy|Refused to/.test(m.text()) && violations.push(m.text()));
    await registerWithCompany(page, account);
    await page.goto("/app/conta");

    const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Notificações" }) });
    await expect(card.getByText("Desligadas neste dispositivo")).toBeVisible();
    await expect(card.getByRole("checkbox", { name: /Lembretes da minha conta/ })).toBeChecked();
    await expect(card.getByRole("checkbox", { name: /Dicas para usar melhor/ })).not.toBeChecked();
    await expect(card.getByRole("checkbox", { name: /Ofertas, promoções/ })).not.toBeChecked();
    await expect(card.getByRole("button", { name: "Activar neste dispositivo" })).toBeEnabled();

    // O service worker regista-se com a CSP da página (worker-src 'self').
    const cdp = await context.newCDPSession(page);
    const registrations = new Map<string, string>();
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations: list }) => {
      for (const r of list) if (!r.isDeleted) registrations.set(r.scopeURL, r.registrationId);
    });
    await cdp.send("ServiceWorker.enable");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
    });
    const origin = new URL(baseURL!).origin;
    await expect.poll(() => registrations.get(`${origin}/`)).toBeTruthy();
    const registrationId = registrations.get(`${origin}/`)!;

    // O Chromium no macOS acerta a lista de getNotifications() com as notificações que o sistema diz estar a mostrar,
    // e uma consulta feita logo a seguir pode apagar da lista a que acabou de chegar (o service worker mostrou-a, o
    // showNotification resolveu). Por isso, a primeira consulta só se faz um segundo depois de cada entrega.
    const deliver = async (payload: object) => {
      await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data: JSON.stringify(payload) });
      await page.waitForTimeout(1_000);
    };
    const shown = () =>
      page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: (n.data as { url: string }).url })),
      );

    await deliver({ title: "Facturas por terminar", body: "Tem 2 rascunhos à espera. Quer terminá-los agora?", url: "/app/invoices", tag: "drafts" });
    await expect.poll(shown).toContainEqual({ title: "Facturas por terminar", body: "Tem 2 rascunhos à espera. Quer terminá-los agora?", tag: "drafts", url: "/app/invoices" });

    // Uma notificação de cada vez: com duas seguidas, a segunda chega a sair da lista do Chromium no macOS.
    await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
    await expect.poll(shown).toEqual([]);

    // Um destino fora da app nunca é aberto: o service worker troca-o pelo painel.
    await deliver({ title: "Olá 👋", body: "Teste", url: "https://exemplo.com/roubo", tag: "tips" });
    await expect.poll(shown).toContainEqual({ title: "Olá 👋", body: "Teste", tag: "tips", url: "/app/dashboard" });

    // Uma nova com a mesma etiqueta substitui a guardada e volta a avisar (renotify); sem isto, o Chrome trocava-a
    // em silêncio e nada aparecia no ecrã (diagnóstico de 07/12/2026).
    const alerts = () =>
      page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, tag: n.tag, renotify: (n as Notification & { renotify?: boolean }).renotify })),
      );
    await deliver({ title: "Dica nova", body: "Outra dica.", url: "/app/invoices", tag: "tips" });
    await expect.poll(alerts).toEqual([{ title: "Dica nova", tag: "tips", renotify: true }]);

    // Sem etiqueta, a notificação sai na mesma: renotify só vai com etiqueta, porque sem ela o browser recusa.
    await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
    await expect.poll(shown).toEqual([]);
    await deliver({ title: "Sem etiqueta", body: "Teste", url: "/app/invoices" });
    await expect.poll(alerts).toEqual([{ title: "Sem etiqueta", tag: "", renotify: false }]);

    // A rota que o service worker chama quando o browser renova a subscrição (revisão de 16/12/2026): a chave
    // pública sai a qualquer um; a troca só com a sessão, do próprio site, e nunca para um endereço alheio.
    const routeCall = (body: object, contentType = "application/json") =>
      page.evaluate(
        async ({ body, contentType }) => {
          const response = await fetch("/api/push/subscription", { method: "POST", headers: { "Content-Type": contentType }, body: JSON.stringify(body) });
          return { status: response.status, body: await response.json() };
        },
        { body, contentType },
      );
    const keys = { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) };
    const fresh = { endpoint: "https://fcm.googleapis.com/fcm/send/e2e-novo", keys };
    expect(await routeCall({ oldEndpoint: "https://fcm.googleapis.com/fcm/send/e2e-desconhecido", subscription: fresh })).toEqual({ status: 403, body: { error: "not_yours" } });
    expect(await routeCall({ oldEndpoint: "http://127.0.0.1/interno", subscription: fresh })).toEqual({ status: 400, body: { error: "invalid_subscription" } });
    expect((await routeCall({}, "text/plain")).status).toBe(415);
    const key = await page.evaluate(async () => (await fetch("/api/push/subscription")).json());
    expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const anonymous = await playwright.request.newContext({ baseURL });
    const noSession = await anonymous.post("/api/push/subscription", { data: { oldEndpoint: fresh.endpoint, subscription: fresh } });
    expect(noSession.status()).toBe(401);
    await anonymous.dispose();

    expect(violations).toEqual([]);
  });
});
