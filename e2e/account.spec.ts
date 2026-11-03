// Conta de ponta a ponta: registo, confirmação do email, empresa, entrada e pedido de nova senha.
// npm run test:e2e (lê .env.local). A conta criada é apagada no fim.
import { expect, test } from "@playwright/test";
import { createEmailVerificationToken } from "better-auth/api";
import { E2E_BASE_URL } from "./env.ts";
import { canRun, captchaEnabled, newTestAccount, removeTestAccount, secret, waitForCaptcha } from "./helpers.ts";

test.describe("conta", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("sem sessão, a área de cliente leva à página de entrada", async ({ page }) => {
    await page.goto("/app/dashboard");
    await expect(page).toHaveURL(/\/entrar/);
  });

  test("registo, confirmação, empresa, entrada e nova senha", async ({ page, context }) => {
    const { email, password, company } = account;
    await test.step("registo", async () => {
      await page.goto("/registar");
      await page.getByLabel("Nome", { exact: true }).fill(account.name);
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Senha", { exact: true }).fill(password);
      await page.getByLabel("Repita a senha").fill(password);
      await waitForCaptcha(page);
      await page.getByRole("button", { name: "Criar conta" }).click();
      await expect(page.getByText("Veja o seu email")).toBeVisible();
    });

    await test.step("sem confirmar o email, não entra", async () => {
      await page.goto("/entrar");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Senha", { exact: true }).fill(password);
      await waitForCaptcha(page);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page).toHaveURL(/\/entrar/);
      await expect(page.getByRole("alert")).toBeVisible();
    });

    await test.step("link de confirmação", async () => {
      // O mesmo token que vai no email (assinado com o segredo do Better Auth), sem ler a caixa de correio.
      const token = await createEmailVerificationToken(secret!, email);
      await page.goto(`/api/auth/verify-email?token=${token}&callbackURL=/criar-empresa`);
      await expect(page).toHaveURL(/\/criar-empresa/);
    });

    await test.step("empresa", async () => {
      await page.getByLabel("Nome da empresa").fill(company);
      await page.getByRole("button", { name: "Começar" }).click();
      await expect(page).toHaveURL(/\/app\/dashboard/);
    });

    await test.step("entrar de novo", async () => {
      await context.clearCookies();
      await page.goto("/entrar");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Senha", { exact: true }).fill(password);
      await waitForCaptcha(page);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page).toHaveURL(/\/app\//);
      await expect(page.getByText(company).first()).toBeVisible();
    });

    // Só com o Turnstile ligado: o servidor recusa um envio sem token, mesmo com email e senha certos.
    if (captchaEnabled) await test.step("sem token do Turnstile, o servidor recusa", async () => {
      const response = await page.request.post("/api/auth/sign-in/email", {
        data: { email, password },
        headers: { origin: E2E_BASE_URL },
      });
      expect(response.status()).toBe(400);
    });

    await test.step("pedido de nova senha", async () => {
      await context.clearCookies();
      await page.goto("/recuperar-senha");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await waitForCaptcha(page);
      await page.getByRole("button", { name: "Enviar link" }).click();
      await expect(page.getByText("Veja o seu email")).toBeVisible();
    });
  });
});
