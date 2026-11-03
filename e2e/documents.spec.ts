// Documentos de ponta a ponta: emitir uma pró-forma, PDF original arquivado com SHA-256, descarga com o
// mesmo SHA-256, envio por email com o original anexado, autor real no histórico, e isolamento.
// npm run test:e2e (lê .env.local). O email vai para um endereço de teste do Resend (delivered+…@resend.dev).
import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { scopedToTenant } from "../src/modules/tenancy/tenant-client.ts";
import { canRun, databaseUrl, issueProformaInPage, newTestAccount, registerWithCompany, removeTestAccount, seedProformaDraft } from "./helpers.ts";

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test.describe("documentos", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-doc");
  const customerEmail = `delivered+cliente-${randomUUID().slice(0, 8)}@resend.dev`;

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("emitir, PDF original, descarga, envio por email e histórico", async ({ page }) => {
    await registerWithCompany(page, account);

    const { tenantId, documentId } = await seedProformaDraft(account, customerEmail);

    await test.step("emitir pela página", () => issueProformaInPage(page, documentId));

    let archivedSha = "";
    await test.step("o original ficou arquivado na emissão", async () => {
      const check = createPrismaClient(databaseUrl!);
      try {
        const pdf = await scopedToTenant(check, tenantId).documentPdf.findFirstOrThrow({ where: { documentId } });
        archivedSha = pdf.sha256;
        expect(sha256(Buffer.from(pdf.content))).toBe(pdf.sha256);
        expect(pdf.mimeType).toBe("application/pdf");
        const user = await check.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });
        expect(pdf.createdBy).toBe(user.id);
      } finally {
        await check.$disconnect();
      }
    });

    await test.step("a descarga entrega o original, com o mesmo SHA-256, sempre", async () => {
      for (let i = 0; i < 2; i++) {
        const response = await page.request.get(`/api/documents/${documentId}/pdf`);
        expect(response.status()).toBe(200);
        expect(response.headers()["content-type"]).toBe("application/pdf");
        expect(response.headers()["cache-control"]).toContain("no-store");
        expect(response.headers()["x-document-sha256"]).toBe(archivedSha);
        const body = await response.body();
        expect(body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
        expect(sha256(body)).toBe(archivedSha);
      }
      expect((await page.request.get(`/api/documents/nao-existe/pdf`)).status()).toBe(404);
    });

    await test.step("enviar por email com o original anexado", async () => {
      await page.getByRole("button", { name: "Enviar por email" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("Para")).toHaveValue(customerEmail);
      await dialog.getByLabel("Mensagem (opcional)").fill("Segue a proposta, conforme falámos.");
      await dialog.getByRole("button", { name: "Enviar", exact: true }).click();
      await expect(page.getByText(`Enviado para ${customerEmail}`)).toBeVisible();

      const check = createPrismaClient(databaseUrl!);
      try {
        const pdf = await scopedToTenant(check, tenantId).documentPdf.findFirstOrThrow({ where: { documentId } });
        const sent = await check.emailOutbox.findFirstOrThrow({ where: { tenantId, attachmentPdfId: pdf.id } });
        expect(sent.kind).toBe("document");
        expect(sent.status).toBe("sent");
        expect(sent.providerId).toBeTruthy();
        expect(sent.html).toBeNull();
        const audit = await check.auditLog.count({ where: { tenantId, action: "document.emailed", targetId: documentId } });
        expect(audit).toBe(1);
      } finally {
        await check.$disconnect();
      }
    });

    await test.step("o histórico mostra quem fez cada coisa", async () => {
      const history = page.locator("section", { has: page.getByRole("heading", { name: "Histórico" }) });
      await expect(history.getByText("Enviado", { exact: true })).toBeVisible();
      await expect(history.getByText(account.name).first()).toBeVisible();
      await expect(history.getByText("Utilizador local")).toHaveCount(0);
    });
  });
});
