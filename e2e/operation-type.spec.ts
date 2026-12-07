// Tipo de operação da AGT (F4 parte 1, docs/agt/plano-homologacao.md): o artigo sugere-o pela unidade, o utilizador
// pode mudar e fica guardado no item; numa linha escrita à mão escolhe-se no editor. Nada é emitido nem enviado à AGT.
// npm run test:e2e -- e2e/operation-type.spec.ts (lê .env.local; base e servidor descartáveis dos e2e).
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { canRun, databaseUrl, newTestAccount, registerWithCompany, removeTestAccount } from "./helpers.ts";

test.describe("tipo de operação da AGT", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-optype");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("o artigo sugere e guarda o tipo; a linha escrita à mão escolhe-o no editor", async ({ page }) => {
    await registerWithCompany(page, account);

    await test.step("novo item: SG para serviço, TB para unidade, e uma escolha não se perde ao mudar a unidade", async () => {
      await page.goto("/app/products");
      await page.getByRole("button", { name: "Novo item" }).first().click();
      const dialog = page.getByRole("dialog");
      const operation = dialog.getByLabel("Tipo de operação *");
      const unit = dialog.getByLabel("Unidade", { exact: true });
      await expect(operation).toHaveValue("SG");
      await unit.selectOption("unit");
      await expect(operation).toHaveValue("TB");
      await operation.selectOption("SE");
      await unit.selectOption("service");
      await expect(operation).toHaveValue("SE");
      await expect(operation.locator("option")).toHaveCount(12);

      await dialog.getByLabel("Código *").fill("AULA-1");
      await dialog.getByLabel("Descrição *").fill("Aula de apoio");
      await dialog.getByLabel("Preço unitário (Kz) *").fill("5000");
      await dialog.getByLabel("Taxa/IVA").selectOption({ label: "IVA 14%" });
      await dialog.getByRole("button", { name: "Guardar" }).click();
      await expect(page.getByText("AULA-1").first()).toBeVisible();

      const db = createPrismaClient(databaseUrl!);
      try {
        const user = await db.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });
        const member = await db.member.findFirstOrThrow({ where: { userId: user.id }, select: { organizationId: true } });
        const item = await db.catalogItem.findFirstOrThrow({ where: { tenantId: member.organizationId, code: "AULA-1" } });
        expect((item.data as { operationType?: string }).operationType).toBe("SE");
      } finally {
        await db.$disconnect();
      }
    });

    await test.step("editor: a linha escrita à mão mostra a escolha do tipo, sem nada escolhido", async () => {
      await page.goto("/app/invoices/new");
      const select = page.getByLabel("Tipo de operação da linha 1").filter({ visible: true });
      await expect(select).toHaveValue("");
      await select.selectOption("TB");
      await expect(select).toHaveValue("TB");
    });
  });
});
