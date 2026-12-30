// Avaria nos pagamentos de ponta a ponta (docs/infra/plano-alerta-pagamentos.md): o cliente vê a mensagem certa e
// fica sem pedido, a equipa recebe um email e o backoffice mostra a avaria. A EasyPay nunca é contactada: o servidor
// arranca com um endereço local onde ninguém responde. Como o resto dos e2e corre com a EasyPay desligada, este só
// corre à parte, com `npm run test:e2e:payments-down`.
import { randomInt, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { PAYMENT_MESSAGES } from "../src/modules/payments/store.ts";
import { E2E_PORT } from "./env.ts";
import { canRun, databaseUrl, newTestAccount, registerWithCompany } from "./helpers.ts";

const ADMIN = `http://admin.localhost:${E2E_PORT}`;
const run = randomUUID().slice(0, 8);
const password = `Equipa-${run}-segura!`;
const staff = (role: string, active = true) => ({ id: randomUUID(), email: `delivered+${role.toLowerCase()}-${active ? "on" : "off"}-${run}@resend.dev`, name: `Equipa ${role}`, role, active });
const admin = staff("PLATFORM_ADMIN");
const team = [admin, staff("FINANCE"), staff("SUPPORT"), staff("FINANCE", false)];

/** Entra no backoffice pelas mesmas rotas da página: define a senha, entra e activa os dois passos. */
async function signInStaff(page: Page) {
  const call = async (path: string, data: unknown) => {
    const response = await page.request.post(`${ADMIN}/api/platform-auth${path}`, { data, headers: { origin: ADMIN, "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" } });
    expect(response.status(), path).toBe(200);
    return (await response.json()) as Record<string, unknown>;
  };
  await call("/request-password-reset", { email: admin.email, redirectTo: "/backoffice/definir-senha" });
  const db = createPrismaClient(databaseUrl!);
  try {
    const row = await db.platformVerification.findFirstOrThrow({ where: { value: admin.id, identifier: { startsWith: "reset-password:" } } });
    await call("/reset-password", { newPassword: password, token: row.identifier.slice("reset-password:".length) });
  } finally {
    await db.$disconnect();
  }
  await call("/sign-in/email", { email: admin.email, password });
  const uri = String((await call("/two-factor/enable", { password })).totpURI);
  const code = await createOTP(base32.decode(new URL(uri).searchParams.get("secret")!), { digits: 6, period: 30 }).totp();
  await call("/two-factor/verify-totp", { code });
}

test.describe("avaria nos pagamentos", () => {
  test.skip(!canRun || process.env.E2E_EASYPAY_DOWN !== "1", "corre à parte, com npm run test:e2e:payments-down");
  // Fica na base descartável: a empresa tem um plano publicado, que não se apaga. A execução seguinte recria a base.
  const account = newTestAccount("e2e-avaria");

  test("o cliente é informado, a equipa recebe um email e o backoffice mostra a avaria", async ({ page }) => {
    test.setTimeout(180_000);
    const db = createPrismaClient(databaseUrl!);
    try {
      await db.platformUser.createMany({ data: team });
      await registerWithCompany(page, account);
      const { organizationId: tenantId } = await db.member.findFirstOrThrow({ where: { user: { email: account.email } } });
      const v = await db.planVersion.create({ data: { planCode: "PRO", version: 10_000 + randomInt(1, 1_000_000_000), tenantId, limits: { users: 4, documentsPerMonth: 200 } } });
      await db.planPrice.create({ data: { planVersionId: v.id, duration: "QUARTERLY", amount: "24000" } });
      await db.planVersion.update({ where: { id: v.id }, data: { status: "published", publishedAt: new Date(), publishedBy: "e2e" } });

      await test.step("cliente: mensagem da avaria, sem pedido a meio; repetir não repete o email", async () => {
        await page.goto("/app/subscription");
        await page.getByRole("tab", { name: "3 meses" }).click();
        await page.getByRole("button", { name: "Escolher Pro" }).click();
        const dialog = page.getByRole("dialog");
        for (let i = 0; i < 2; i += 1) {
          await dialog.getByRole("button", { name: "Gerar referência" }).click();
          await expect.poll(async () => (await db.paymentProviderIncident.findFirst())?.failures ?? 0, { timeout: 20_000 }).toBe(i + 1);
        }
        await expect(dialog.getByRole("alert")).toContainText(PAYMENT_MESSAGES.providerDown);
        await expect(page.getByText(/EasyPay/)).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("cliente.png") });
        expect(await db.subscriptionOrder.count({ where: { tenantId, status: "pending" } })).toBe(0);
        expect(await db.paymentAttempt.count({ where: { tenantId, status: { not: "expired" } } })).toBe(0);
      });

      await test.step("equipa: um email a quem vê pagamentos e tem a conta activa", async () => {
        const sent = await db.emailOutbox.findMany({ where: { kind: "operations" }, select: { toAddress: true } });
        expect(sent.map((e) => e.toAddress).sort()).toEqual([team[0].email, team[1].email].sort());
      });

      await test.step("backoffice: a avaria aparece em Pagamentos e na Monitorização, e desaparece quando fecha", async () => {
        await signInStaff(page);
        const sentence = /A EasyPay não está a responder aos nossos pedidos desde as? \d{1,2}h\d{2} de \d{1,2} de \p{Lu}\p{Ll}+\. Erro: pedido de acesso, sem resposta\./u;
        await page.goto(`${ADMIN}/backoffice/pagamentos`);
        await expect(page.getByText(sentence)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("pagamentos.png") });
        await page.goto(`${ADMIN}/backoffice/monitorizacao`);
        const service = page.getByRole("listitem").filter({ hasText: "EasyPay (referências)" });
        await expect(service.getByText(sentence)).toBeVisible();
        await expect(service.getByText("Com erro")).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("monitorizacao.png") });

        await db.paymentProviderIncident.updateMany({ data: { closedAt: new Date(), closedBy: "probe" } });
        await page.reload();
        await expect(service.getByText("Ligado", { exact: true })).toBeVisible();
        await page.goto(`${ADMIN}/backoffice/pagamentos`);
        await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();
        await expect(page.getByText(sentence)).toHaveCount(0);
      });
    } finally {
      await db.$disconnect();
    }
  });
});
