// Impressão do navegador (botão «Imprimir»): o documento sai inteiro, uma via por página conforme o N.º de
// cópias configurado (Original, Duplicado, Triplicado), sem páginas em branco nem cortes, tanto na
// pré-visualização A4 do editor (dentro de uma janela) como na página do documento emitido. Num ecrã de telemóvel, o A4 do ecrã encolhe por inteiro em vez de apertar colunas.
// O PDF é o da impressão do Chromium (page.pdf, media print), não o PDF do servidor.
import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { scopedToTenant } from "../src/modules/tenancy/tenant-client.ts";
import { canRun, databaseUrl, newTestAccount, registerWithCompany, removeTestAccount, seedProformaDraft } from "./helpers.ts";

const PHONE = { width: 390, height: 844 };

function pdfPageCount(pdf: Buffer): number {
  return pdf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g)?.length ?? 0;
}

/** O que a impressão mostra: só a cópia do papel, com o documento completo. */
async function expectPrintShowsOnlyTheDocument(page: Page, name: string, copies: readonly string[]) {
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await test.info().attach(`${name}.pdf`, { body: pdf, contentType: "application/pdf" });
  await writeFile(test.info().outputPath(`${name}.pdf`), pdf);
  // Uma página por via: nem mais (páginas em branco), nem menos (vias em falta).
  expect(pdfPageCount(pdf)).toBe(copies.length);

  await page.emulateMedia({ media: "print" });
  try {
    const printed = page.locator("body > .print-root .print-area");
    await expect(printed).toHaveCount(copies.length);
    for (const [i, copy] of copies.entries()) {
      const via = printed.nth(i);
      await expect(via).toBeVisible();
      await expect(via).toContainText(copy);
      await expect(via).toContainText("Serviço de teste E2E");
      await expect(via).toContainText("Sumário");
    }
    for (const open of await page.locator("dialog[open]").all()) await expect(open).toBeHidden();
    // Nada mais da página ocupa espaço antes do documento.
    const top = await printed.first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(top).toBeLessThan(5);
    // Nem depois: a altura impressa é só a do documento, mesmo num ecrã mais alto do que a folha (o
    // Safari do iPhone mantinha a altura mínima do ecrã no body e juntava uma página em branco).
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: viewport?.width ?? 390, height: 3000 });
    try {
      const heights = await page.evaluate(() => ({
        page: document.body.getBoundingClientRect().height,
        paper: document.querySelector("body > .print-root")!.getBoundingClientRect().height,
      }));
      expect(heights.page).toBeLessThanOrEqual(Math.ceil(heights.paper) + 1);
    } finally {
      if (viewport) await page.setViewportSize(viewport);
    }
  } finally {
    await page.emulateMedia({ media: null });
  }
}

/** No ecrã estreito, o papel mantém a largura de desenho e é reduzido, sem sair do ecrã. */
async function expectScaledOnScreen(page: Page, scope: ReturnType<Page["locator"]>, name: string) {
  const paper = scope.locator("article.print-area");
  await expect(paper).toBeVisible();
  const box = await paper.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(PHONE.width + 1);
  const zoom = await paper.evaluate((el) => Number(getComputedStyle(el.parentElement!).zoom));
  expect(zoom).toBeLessThan(1);
  await paper.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath(`ecra-${name}.png`) });
}

/** Muda o N.º de cópias nas Configurações da empresa, como o titular faria. */
async function setCompanyCopies(tenantId: string, copies: "original" | "duplicate" | "triplicate") {
  const db = createPrismaClient(databaseUrl!);
  try {
    const scoped = scopedToTenant(db, tenantId);
    const profile = await scoped.companyProfile.findFirstOrThrow({ where: { tenantId } });
    const data = profile.data as { documents: Record<string, unknown> };
    await scoped.companyProfile.update({ where: { tenantId }, data: { data: { ...data, documents: { ...data.documents, copies } } as never } });
  } finally {
    await db.$disconnect();
  }
}

test.describe("impressão do documento", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-print");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("vias pelo N.º de cópias, na pré-visualização A4 e no documento emitido, no telemóvel", async ({ page }) => {
    test.setTimeout(120_000);
    await registerWithCompany(page, account);
    // Um rascunho para a pré-visualização e outro, nunca aberto no editor, para emitir.
    const { documentId, tenantId } = await seedProformaDraft(account, "delivered+cliente-print@resend.dev");
    const { documentId: issuedId } = await seedProformaDraft(account, "delivered+cliente-print@resend.dev");
    await page.setViewportSize(PHONE);

    // Valor de fábrica da empresa: «Em duplicado».
    await test.step("pré-visualização A4 do editor, dentro da janela, em duplicado", async () => {
      await page.goto(`/app/invoices/${documentId}/edit`);
      await page.getByRole("button", { name: "A4 · abrir" }).click();
      const dialog = page.getByRole("dialog", { name: "Pré-visualização A4" });
      await expect(dialog).toBeVisible();
      // Com a janela deslocada até meio, como quem lê o documento antes de imprimir.
      await dialog.locator(".overflow-y-auto").evaluate((el) => el.scrollTo(0, el.scrollHeight / 2));
      await expectPrintShowsOnlyTheDocument(page, "pre-visualizacao", ["Original", "Duplicado"]);
      await expectScaledOnScreen(page, dialog, "pre-visualizacao");
      await dialog.getByRole("button", { name: "Fechar" }).last().click();
    });

    await test.step("documento emitido, com a empresa configurada só para o original", async () => {
      await setCompanyCopies(tenantId, "original");
      // Emite com o botão da coluna lateral, que só existe no ecrã largo; depois abre o documento.
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/app/invoices/${issuedId}/edit`);
      await page.getByRole("button", { name: "Emitir pró-forma" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Emitir", exact: true }).click();
      await expect(page.getByText(/Pró-forma PP \d{4}\/\d+ emitida/)).toBeVisible({ timeout: 20_000 });
      await page.setViewportSize(PHONE);
      await page.goto(`/app/invoices/${issuedId}`);
      await expect(page.getByRole("button", { name: "Imprimir" })).toBeVisible({ timeout: 20_000 });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expectPrintShowsOnlyTheDocument(page, "emitido", ["Original"]);
      await expect(page.locator("body > .print-root")).not.toContainText("Duplicado");
      await expectScaledOnScreen(page, page.locator("main"), "emitido");
    });
  });
});
