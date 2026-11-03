// Configurações: Utilizadores e perfis (convidar até ao limite do plano, cancelar, reenviar) e Mensagens de
// email (guardadas na empresa e já escritas na janela de envio). npm run test:e2e (lê .env.local).
// Os convites vão para endereços de teste do Resend (delivered+…@resend.dev) e o envio fica na fila.
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { trialLimits } from "../src/modules/plans/config/trial.ts";
import { canRun, databaseUrl, issueProformaInPage, newTestAccount, registerWithCompany, removeTestAccount, seedProformaDraft } from "./helpers.ts";

const invitee = (label: string) => `delivered+${label}-${randomUUID().slice(0, 8)}@resend.dev`;

async function openTab(page: Page, name: string) {
  await page.goto("/app/settings");
  await page.getByRole("tab", { name }).click();
}

test.describe("configurações: equipa e email", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-team");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("convidar até ao limite, cancelar e reenviar; mensagens de email guardadas e usadas no envio", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await registerWithCompany(page, account);
    const { tenantId, documentId } = await seedProformaDraft(account, invitee("cliente"));
    const limit = trialLimits().users;

    await test.step("a equipa mostra o proprietário e os lugares", async () => {
      await openTab(page, "Utilizadores");
      const team = page.getByRole("list", { name: "Equipa" });
      await expect(team.getByText(account.name)).toBeVisible();
      await expect(team.getByText("Você")).toBeVisible();
      await expect(team.getByText("Proprietário")).toBeVisible();
      await expect(page.getByText(`1 de ${limit} lugares`)).toBeVisible();
      // O proprietário não se retira nem muda de papel.
      await expect(team.getByRole("button", { name: /Retirar/ })).toHaveCount(0);
      await expect(team.getByRole("combobox")).toHaveCount(0);
    });

    const invited: string[] = [];
    await test.step("convidar até encher os lugares", async () => {
      for (let i = 1; i < limit; i++) {
        const address = invitee(`convidado${i}`);
        await page.getByLabel("Email da pessoa").fill(address);
        await page.getByLabel("Papel").selectOption(i === 1 ? "accountant" : "operator");
        await page.getByRole("button", { name: "Enviar convite" }).click();
        await expect(page.getByText(`Convite enviado para ${address}`)).toBeVisible();
        invited.push(address);
      }
      const pending = page.getByRole("list", { name: "Convites por aceitar" });
      await expect(pending.getByRole("listitem")).toHaveCount(limit - 1);
      await expect(pending.getByText(invited[0])).toBeVisible();
      await expect(pending.getByText(/Contabilista · por aceitar até/)).toBeVisible();
      await expect(page.getByText(`${limit} de ${limit} lugares`)).toBeVisible();
      await expect(page.getByText(/Chegou ao limite de utilizadores do seu plano/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Enviar convite" })).toHaveCount(0);
    });

    await test.step("reenviar não ocupa lugar; cancelar liberta um", async () => {
      await page.getByRole("button", { name: "Reenviar" }).first().click();
      await expect(page.getByText(`Convite reenviado para ${invited[0]}`)).toBeVisible();
      await expect(page.getByText(`${limit} de ${limit} lugares`)).toBeVisible();

      await page.getByRole("button", { name: `Cancelar o convite de ${invited[0]}` }).click();
      await expect(page.getByText("Convite cancelado")).toBeVisible();
      await expect(page.getByText(`${limit - 1} de ${limit} lugares`)).toBeVisible();
      await expect(page.getByRole("button", { name: "Enviar convite" })).toBeVisible();
    });

    await test.step("os convites ficaram na base e na auditoria", async () => {
      const db = createPrismaClient(databaseUrl!);
      try {
        expect(await db.invitation.count({ where: { organizationId: tenantId, status: "pending" } })).toBe(limit - 2);
        expect(await db.invitation.count({ where: { organizationId: tenantId, status: "canceled" } })).toBe(1);
        expect(await db.auditLog.count({ where: { tenantId, action: "member.invited" } })).toBeGreaterThanOrEqual(limit - 1);
        expect(await db.auditLog.count({ where: { tenantId, action: "member.invitation_cancelled" } })).toBe(1);
        const outbox = await db.emailOutbox.count({ where: { kind: "invitation", toAddress: { in: invited } } });
        expect(outbox).toBeGreaterThanOrEqual(limit - 1);
      } finally {
        await db.$disconnect();
      }
    });

    const message = "Obrigado pela preferência. Qualquer dúvida, estamos ao dispor.";
    await test.step("guardar a mensagem de email das facturas", async () => {
      await openTab(page, "Email");
      await page.getByLabel("Facturas, notas e pró-formas").fill(message);
      await page.getByLabel("Recibos").fill("Confirmamos a recepção do seu pagamento.");
      await page.getByRole("button", { name: "Guardar" }).click();
      await expect(page.getByText("Mensagens de email guardadas")).toBeVisible();
      await openTab(page, "Email");
      await expect(page.getByLabel("Facturas, notas e pró-formas")).toHaveValue(message);
    });

    await test.step("a janela de envio já traz a mensagem e pode mudar-se", async () => {
      await issueProformaInPage(page, documentId);
      await page.getByRole("button", { name: "Enviar por email" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("Mensagem (opcional)")).toHaveValue(message);
      await dialog.getByLabel("Mensagem (opcional)").fill("Outra mensagem só para este envio.");
      await dialog.getByRole("button", { name: "Voltar" }).click();
    });

    expect(errors).toEqual([]);
  });
});
