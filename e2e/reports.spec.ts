// Relatórios de ponta a ponta: uma pró-forma emitida pela app aparece à parte (sem valor fiscal), o CSV
// sai com os valores congelados e fica na auditoria, o período inválido é recusado, e o operador não entra.
// npm run test:e2e (lê .env.local). Só a base local.
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { scopedToTenant } from "../src/modules/tenancy/tenant-client.ts";
import { formatMoney } from "../src/modules/invoicing/domain/money.ts";
import { todayInLuanda } from "../src/modules/invoicing/config/commercial-terms.ts";
import { canRun, databaseUrl, issueProformaInPage, newTestAccount, registerWithCompany, removeTestAccount, seedProformaDraft } from "./helpers.ts";

test.describe("relatórios", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-rel");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("pró-forma à parte, CSV auditado, período inválido e papel sem acesso", async ({ page }) => {
    test.setTimeout(120_000);
    await registerWithCompany(page, account);
    const { tenantId, userId, documentId } = await seedProformaDraft(account, `delivered+rel-${randomUUID().slice(0, 8)}@resend.dev`);
    await issueProformaInPage(page, documentId);

    const db = createPrismaClient(databaseUrl!);
    try {
      const issued = await scopedToTenant(db, tenantId).document.findFirstOrThrow({ where: { id: documentId } });
      const number = issued.number!;
      const total = (issued.data as { totals: { total: string } }).totals.total;
      const today = todayInLuanda();

      await test.step("resumo: a pró-forma conta à parte e o facturado fica a zero", async () => {
        await page.goto(`/app/reports?de=${today}&ate=${today}`);
        await expect(page.getByRole("heading", { name: "Relatórios", level: 1 })).toBeVisible();
        const proformas = page.getByRole("region", { name: "Pró-formas" });
        await expect(proformas).toContainText(formatMoney(total));
        await expect(proformas).toContainText("1 emitida");
        await expect(page.getByRole("region", { name: "Facturado" })).toContainText(formatMoney("0"));
      });

      await test.step("documentos: a pró-forma aparece com o número e sem valor fiscal", async () => {
        await page.getByRole("navigation", { name: "Relatórios" }).getByRole("link", { name: "Documentos" }).click();
        await expect(page).toHaveURL(/vista=documents/);
        const row = page.getByRole("row", { name: new RegExp(number.replace(/[/]/g, "\\/")) });
        await expect(row).toContainText("Sem valor fiscal");
        await expect(row).toContainText(formatMoney(total));
      });

      await test.step("impostos: sem documentos fiscais, nada a declarar", async () => {
        await page.getByRole("navigation", { name: "Relatórios" }).getByRole("link", { name: "Impostos" }).click();
        await expect(page.getByText("Sem documentos fiscais neste período")).toBeVisible();
      });

      await test.step("CSV: os mesmos valores, protegido, e fica na auditoria", async () => {
        const response = await page.request.get(`/api/reports/documents?de=${today}&ate=${today}`);
        expect(response.status()).toBe(200);
        expect(response.headers()["content-type"]).toContain("text/csv");
        expect(response.headers()["cache-control"]).toContain("no-store");
        const csv = (await response.body()).toString("utf8");
        expect(csv.startsWith("﻿Data;Tipo;Número")).toBe(true);
        expect(csv).toContain(`${today};Factura pró-forma;${number};Cliente E2E, Lda;5000000002;Emitido;`);
        expect(csv).toContain(total.replace(".", ","));
        const audit = await db.auditLog.findMany({ where: { tenantId, action: "report.exported", actorId: userId } });
        expect(audit).toHaveLength(1);
        expect(audit[0].metadata).toMatchObject({ from: today, to: today, rows: 1, format: "csv" });
      });

      await test.step("JSON: o documento completo, marcado sem valor fiscal, e fica na auditoria", async () => {
        await page.goto(`/app/reports?de=${today}&ate=${today}`);
        const href = await page.getByRole("link", { name: "Exportar documentos (JSON)" }).getAttribute("href");
        const response = await page.request.get(href!);
        expect(response.status()).toBe(200);
        expect(response.headers()["content-type"]).toContain("application/json");
        expect(response.headers()["cache-control"]).toContain("no-store");
        expect(response.headers()["content-disposition"]).toContain(".json");
        const file = await response.json();
        expect(file).toMatchObject({ format: "vn-invoice-documents", period: { from: today, to: today }, documentCount: 1 });
        expect(file.documents[0]).toMatchObject({ number, type: "proforma", fiscal: false, agt: null, totals: { total } });
        expect(file.documents[0].pdfSha256).toMatch(/^[0-9a-f]{64}$/);
        const audit = await db.auditLog.findMany({ where: { tenantId, action: "report.exported", actorId: userId }, orderBy: { occurredAt: "desc" } });
        expect(audit).toHaveLength(2);
        expect(audit[0].metadata).toMatchObject({ from: today, to: today, rows: 1, format: "json" });
        expect((await page.request.get(`/api/reports/documents?de=${today}&ate=${today}&formato=xml`)).status()).toBe(400);
      });

      await test.step("JSON de um documento: botão na página, e fica na auditoria", async () => {
        await page.goto(`/app/invoices/${documentId}`);
        const href = await page.getByRole("link", { name: "JSON", exact: true }).getAttribute("href");
        const response = await page.request.get(href!);
        expect(response.status()).toBe(200);
        const file = await response.json();
        expect(file).toMatchObject({ period: null, documentCount: 1 });
        expect(file.documents[0].number).toBe(number);
        expect((await page.request.get(`/api/documents/${randomUUID()}/json`)).status()).toBe(404);
        const audit = await db.auditLog.findMany({ where: { tenantId, action: "document.json_downloaded", actorId: userId } });
        expect(audit).toHaveLength(1);
        expect(audit[0]).toMatchObject({ targetId: documentId, metadata: { number } });
      });

      await test.step("período inválido: recusado no CSV e avisado na página", async () => {
        expect((await page.request.get(`/api/reports/documents?de=2026-10-31&ate=2026-10-01`)).status()).toBe(400);
        await page.goto(`/app/reports?de=2026-10-31&ate=2026-10-01`);
        await expect(page.getByRole("alert").filter({ hasText: "A data de início tem de ser anterior" })).toBeVisible();
      });

      await test.step("operador: sem relatórios nem exportação", async () => {
        // O papel é lido da base em cada pedido; passa a operador só para este passo (a conta é apagada no fim).
        await db.member.updateMany({ where: { organizationId: tenantId, userId }, data: { role: "operator" } });
        await page.goto("/app/reports");
        await expect(page.getByText("Sem acesso aos relatórios")).toBeVisible();
        await expect(page.getByRole("link", { name: /Exportar/ })).toHaveCount(0);
        expect((await page.request.get(`/api/reports/documents`)).status()).toBe(403);
        expect((await page.request.get(`/api/reports/documents?formato=json`)).status()).toBe(403);
        // Um documento de cada vez segue a permissão do PDF, que o operador tem.
        expect((await page.request.get(`/api/documents/${documentId}/json`)).status()).toBe(200);
      });
    } finally {
      await db.$disconnect();
    }
  });
});
