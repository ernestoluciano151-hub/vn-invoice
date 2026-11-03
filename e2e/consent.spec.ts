// Consentimentos de ponta a ponta: um «sim» dado a um texto que entretanto mudou deixa de contar, a
// pessoa vê o aviso em «A minha conta», volta a marcar e fica a prova com a versão actual do texto.
// npm run test:e2e (base descartável dos e2e).
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { CONSENT_TEXTS, CONSENT_TEXT_VERSION } from "../src/modules/communications/domain/consent.ts";
import { canRun, databaseUrl, newTestAccount, registerWithCompany, removeTestAccount } from "./helpers.ts";

test.describe("consentimentos", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-cons");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("um sim a um texto antigo pede renovação e a renovação fica provada", async ({ page }) => {
    await registerWithCompany(page, account);
    const db = createPrismaClient(databaseUrl!);
    try {
      const { id: userId } = await db.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });
      // Como se a newsletter tivesse sido aceite com um texto anterior (só na base descartável dos e2e).
      const oldVersion = `2026-01-01-antigo-${randomUUID().slice(0, 4)}`;
      await db.communicationPreference.upsert({ where: { userId }, create: { userId, commercial: false, newsletter: true }, update: { newsletter: true } });
      await db.consentEvent.create({ data: { userId, purpose: "newsletter", value: true, source: "preferences", textVersion: oldVersion } });

      await page.goto("/app/conta");
      await expect(page.getByRole("status").filter({ hasText: "Mudámos o texto desta autorização" })).toBeVisible();
      const newsletter = page.getByRole("checkbox", { name: CONSENT_TEXTS.newsletter });
      await expect(newsletter).not.toBeChecked();

      await newsletter.check();
      await page.getByRole("button", { name: "Guardar escolhas" }).click();
      await expect(page.getByText("Escolhas guardadas")).toBeVisible();

      const latest = await db.consentEvent.findFirstOrThrow({ where: { userId, purpose: "newsletter" }, orderBy: { occurredAt: "desc" } });
      expect(latest).toMatchObject({ value: true, source: "preferences", textVersion: CONSENT_TEXT_VERSION });

      await page.reload();
      await expect(page.getByText("Mudámos o texto")).toHaveCount(0);
      await expect(newsletter).toBeChecked();
    } finally {
      await db.$disconnect();
    }
  });
});
