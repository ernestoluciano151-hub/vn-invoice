// Conta de ponta a ponta: registo, confirmação do email, empresa, entrada e pedido de nova senha.
// npm run test:e2e (lê .env.local). A conta criada é apagada no fim.
import { expect, test } from "@playwright/test";
import { createEmailVerificationToken } from "better-auth/api";
import { E2E_BASE_URL } from "./env.ts";
import { canRun, captchaEnabled, newTestAccount, removeTestAccount, resetSignUpRateLimit, secret, waitForCaptcha } from "./helpers.ts";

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
    // Percurso longo (registo, duas entradas, eliminação, novos registos e nova senha) no servidor de desenvolvimento,
    // com o Turnstile a resolver em cada formulário: os 30 segundos de omissão não chegam.
    test.setTimeout(120_000);
    const { email, password, company } = account;
    await test.step("registo", async () => {
      await page.goto("/registar");
      await expect(page.getByRole("button", { name: "Criar conta" })).toBeDisabled();
      await page.getByLabel("Nome", { exact: true }).fill(account.name);
      await page.getByLabel("NIF", { exact: true }).fill(account.taxId);
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Senha", { exact: true }).fill("abc");
      await expect(page.getByRole("meter", { name: "Força da senha" })).toHaveAttribute("aria-valuetext", "Senha fraca");
      await page.getByLabel("Senha", { exact: true }).fill(password);
      await expect(page.getByRole("meter", { name: "Força da senha" })).toHaveAttribute("aria-valuetext", "Senha segura");
      await page.getByLabel("Repita a senha").fill(password);
      // Termos e Condições (D-23): sem a caixa marcada, o formulário não sai.
      const terms = page.getByRole("checkbox", { name: /Li e aceito os Termos e Condições/ });
      await expect(terms).not.toBeChecked();
      // O texto lê-se numa janela por cima do registo: o que já foi escrito fica e a caixa não se marca sozinha.
      await page.getByRole("button", { name: "Ler os Termos e Condições" }).click();
      const termsDialog = page.getByRole("dialog", { name: "Termos e Condições" });
      await expect(termsDialog.getByRole("heading", { name: "Renovação e conta pausada" })).toBeVisible();
      await termsDialog.getByRole("button", { name: "Fechar" }).last().click();
      await expect(termsDialog).toHaveCount(0);
      await expect(page).toHaveURL(/\/registar/);
      await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
      await expect(terms).not.toBeChecked();
      // Com tudo preenchido mas sem os Termos aceites, o botão fica apagado: não há conta sem concordar.
      await expect(page.getByRole("button", { name: "Criar conta" })).toBeDisabled();
      await terms.check();
      await expect(page.getByRole("button", { name: "Criar conta" })).toBeEnabled();
      await terms.uncheck();
      await expect(page.getByRole("button", { name: "Criar conta" })).toBeDisabled();
      await terms.check();
      await waitForCaptcha(page);
      await page.getByRole("button", { name: "Criar conta" }).click();
      await expect(page.getByText("Veja o seu email")).toBeVisible({ timeout: 20_000 }); // o registo envia o email antes de responder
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

    await test.step("empresa, com o NIF do registo", async () => {
      await expect(page.getByLabel("NIF", { exact: true })).toHaveValue(account.taxId);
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

    await test.step("eliminar conta em «A minha conta»: aviso de exportação, motivo opcional e confirmação; o pedido pode ser cancelado", async () => {
      await page.goto("/app/conta");
      const card = page.getByRole("region", { name: "Eliminar conta" });
      await card.getByRole("button", { name: "Eliminar conta" }).click();
      const exportStep = page.getByRole("dialog", { name: "Já exportou as suas informações?" });
      await expect(exportStep.getByRole("link", { name: "Ir para os Relatórios e exportar" })).toBeVisible();
      await exportStep.getByRole("button", { name: "Já exportei, continuar" }).click();
      const reasonStep = page.getByRole("dialog", { name: "Porque quer eliminar a conta?" });
      await reasonStep.getByRole("radio", { name: "Mudei para outro programa" }).check();
      await reasonStep.getByLabel("Quer contar-nos mais? (opcional)").fill("Teste automático.");
      await reasonStep.getByRole("button", { name: "Continuar" }).click();
      const confirmStep = page.getByRole("dialog", { name: "Confirmar a eliminação da conta" });
      const confirmButton = confirmStep.getByRole("button", { name: "Confirmar a eliminação" });
      await expect(confirmButton).toBeDisabled();
      await confirmStep.getByRole("checkbox").check();
      await confirmButton.click();
      await expect(card.getByText("Pedido em aberto")).toBeVisible();
      await card.getByRole("button", { name: "Cancelar o pedido" }).click();
      await page.getByRole("dialog", { name: "Cancelar o pedido de eliminação?" }).getByRole("button", { name: "Cancelar o pedido" }).click();
      await expect(card.getByRole("button", { name: "Eliminar conta" })).toBeVisible();
    });

    await test.step("o mesmo email ou o mesmo NIF não abrem outra conta: aviso e botão para entrar na que existe (D-26)", async () => {
      await resetSignUpRateLimit();
      await context.clearCookies();
      async function tryAgain(taxId: string, address: string) {
        await page.goto("/registar");
        await page.getByLabel("Nome", { exact: true }).fill(account.name);
        await page.getByLabel("NIF", { exact: true }).fill(taxId);
        await page.getByLabel("Email", { exact: true }).fill(address);
        await page.getByLabel("Senha", { exact: true }).fill(password);
        await page.getByLabel("Repita a senha").fill(password);
        await page.getByRole("checkbox", { name: /Li e aceito os Termos e Condições/ }).check();
        await waitForCaptcha(page);
        await page.getByRole("button", { name: "Criar conta" }).click();
      }
      await tryAgain(`7${Date.now() % 1_000_000_000}`, email);
      await expect(page.getByRole("alert").filter({ hasText: "Já existe uma conta com este email." })).toBeVisible();
      await tryAgain(account.taxId, `delivered+outra-${Date.now()}@resend.dev`);
      await expect(page.getByRole("alert").filter({ hasText: "Já existe uma conta com este NIF." })).toBeVisible();
      await page.getByRole("link", { name: "Entrar na conta existente" }).click();
      await expect(page).toHaveURL(/\/entrar$/);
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
      await expect(page.getByText("Veja o seu email")).toBeVisible({ timeout: 20_000 }); // o registo envia o email antes de responder
    });
  });
});
