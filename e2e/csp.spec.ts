// Content Security Policy de ponta a ponta: cada página traz a política com um nonce novo, os scripts do
// Next.js levam esse nonce, e nada é bloqueado nas páginas principais, incluindo o widget do Chatwoot
// (quando ligado) e a página de entrada. Qualquer violação registada pelo browser faz o teste falhar.
import { expect, test, type Page } from "@playwright/test";
import { canRun, newTestAccount, registerWithCompany, removeTestAccount } from "./helpers.ts";

/** Guarda as violações da CSP que o browser assinala na página (evento securitypolicyviolation). */
async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const store: string[] = [];
    (window as unknown as { __cspViolations: string[] }).__cspViolations = store;
    document.addEventListener("securitypolicyviolation", (e) => store.push(`${e.effectiveDirective} ${e.blockedURI}`));
  });
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy/i.test(m.text())) consoleErrors.push(m.text());
  });
  return async () => [...(await page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [])), ...consoleErrors];
}

test.describe("content security policy", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-csp");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("política com nonce por pedido e nenhuma violação nas páginas principais", async ({ page }) => {
    test.setTimeout(90_000);
    const violations = await watchViolations(page);

    const first = await page.goto("/entrar");
    const csp = first!.headers()["content-security-policy"];
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    // Os scripts do Next.js levam o nonce do pedido; um segundo pedido tem outro.
    expect(await page.locator(`script[nonce]`).count()).toBeGreaterThan(0);
    const second = await page.request.get("/entrar");
    expect(second.headers()["content-security-policy"]).not.toContain(nonce);

    await registerWithCompany(page, account);
    for (const path of ["/app/dashboard", "/app/invoices/new", "/app/customers", "/app/reports", "/app/conta", "/app/help", "/"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await violations(), `violações em ${path}`).toEqual([]);
    }

    // Controlo: uma imagem de fora é bloqueada e o registo apanha-a (o teste não passa por estar cego).
    await page.evaluate(() => {
      const img = document.createElement("img");
      img.src = "https://exemplo.invalid/pixel.png";
      document.body.append(img);
    });
    await expect.poll(violations).toContainEqual(expect.stringContaining("img-src https://exemplo.invalid"));
  });
});
