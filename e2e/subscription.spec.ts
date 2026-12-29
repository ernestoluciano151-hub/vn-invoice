// Subscrição de ponta a ponta (doc. 04 §5 e §6, D-20): o estado real em Subscrição, o pedido de um plano, a
// faixa quando o trial acaba e a conta pausada por inteiro (páginas, ajuda, PDF e exportação levam à página da
// conta pausada; só a subscrição e a conta pessoal continuam). npm run test:e2e (lê .env.local). O fim do trial é
// antecipado e os planos postos à venda (versão privada publicada só para esta empresa) na base descartável.
import { randomInt, randomUUID } from "node:crypto";
import { expect, request as playwrightRequest, test } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { documentColumns } from "../src/modules/documents/repository.ts";
import { newDocument } from "../src/modules/documents/domain/lifecycle.ts";
import type { StoredDocument } from "../src/modules/documents/stored.ts";
import { PAYMENTS_UNAVAILABLE } from "../src/modules/payments/domain/messages.ts";
import { SUBSCRIPTION_EXPIRED } from "../src/modules/subscriptions/domain/messages.ts";
import type { ProviderCharge } from "../src/modules/payments/domain/provider.ts";
import { ensureReference, openAttempt, settleAttempt, type SettlementProvider } from "../src/modules/payments/store.ts";
import { placeOrder } from "../src/modules/subscriptions/orders-store.ts";
import { scopedToTenant } from "../src/modules/tenancy/tenant-client.ts";
import { canRun, databaseUrl, issueProformaInPage, newTestAccount, registerWithCompany, removeTestAccount, seedProformaDraft } from "./helpers.ts";

/** PRO à venda só para esta empresa: versão privada publicada (o catálogo público continua em rascunho, D-04). */
async function putPlansOnSale(tenantId: string) {
  const db = createPrismaClient(databaseUrl!);
  try {
    const v = await db.planVersion.create({
      data: { planCode: "PRO", version: 10_000 + randomInt(1, 1_000_000_000), tenantId, limits: { users: 4, documentsPerMonth: 200 } },
    });
    for (const [duration, amount] of [["QUARTERLY", "24000"], ["SEMIANNUAL", "45600"], ["ANNUAL", "86400"]]) {
      await db.planPrice.create({ data: { planVersionId: v.id, duration, amount } });
    }
    await db.planVersion.update({ where: { id: v.id }, data: { status: "published", publishedAt: new Date(), publishedBy: "e2e" } });
  } finally {
    await db.$disconnect();
  }
}

/**
 * Pedido gravado directamente na base: na aplicação, o pedido só nasce com a referência da EasyPay, que nos e2e
 * está desligada. Serve para verificar como a página mostra um pedido por pagar.
 */
async function seedOrder(tenantId: string, userId: string) {
  const db = createPrismaClient(databaseUrl!);
  try {
    const placed = await placeOrder(db, tenantId, userId, { planCode: "PRO", duration: "QUARTERLY" });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
  } finally {
    await db.$disconnect();
  }
}

test.describe("subscrição", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-subs");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("trial em curso, pedido de plano, fim do trial e conta pausada por inteiro", async ({ page }) => {
    // Percurso longo (registo, emissão, pedido, pausa e várias páginas) no servidor de desenvolvimento.
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await registerWithCompany(page, account);
    const { tenantId, userId, documentId } = await seedProformaDraft(account, `delivered+subs-${randomUUID().slice(0, 8)}@resend.dev`);

    await test.step("em trial: estado, uso do mês e lugares lidos do servidor, sem faixa", async () => {
      await page.goto("/app/subscription");
      await expect(page.getByText("Período de experiência", { exact: true })).toBeVisible();
      await expect(page.getByText(/Experimente tudo até .+, com os limites do plano Pro\./)).toBeVisible();
      await expect(page.getByRole("meter", { name: "Documentos este mês" })).toHaveAttribute("aria-valuemax", "200");
      await expect(page.getByRole("meter", { name: "Utilizadores e convites" })).toHaveAttribute("aria-valuenow", "1");
      await expect(page.getByRole("tab", { name: "3 meses" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Ver planos" })).toHaveCount(0);
    });

    await test.step("consulta de NIF só com sessão e empresa (a rota não serve de passagem aberta para o portal)", async () => {
      const anonymous = await playwrightRequest.newContext({ baseURL: page.url() });
      try {
        const outside = await anonymous.post("/api/taxpayer-lookup", { data: { taxId: "5000000000" } });
        expect(outside.status()).toBe(401);
        expect((await outside.json()).code).toBe("not_allowed");
      } finally {
        await anonymous.dispose();
      }
      // Com sessão, um NIF inválido é recusado antes de chegar ao portal: prova que a guarda deixa passar.
      const inside = await page.request.post("/api/taxpayer-lookup", { data: { taxId: "!!" } });
      expect(inside.status()).toBe(400);
      expect((await inside.json()).code).toBe("invalid");
    });

    await test.step("emitir enquanto o trial dura", async () => {
      await issueProformaInPage(page, documentId);
    });

    await test.step("pedido de plano no trial: valor do servidor, código inválido recusado, sem EasyPay não há pedido, um de cada vez, cancelar", async () => {
      await putPlansOnSale(tenantId);
      await page.goto("/app/subscription");
      await page.getByRole("tab", { name: "3 meses" }).click();
      await page.getByRole("button", { name: "Escolher Pro" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText("Total a pagar")).toBeVisible();
      // O preço trimestral posto à venda acima (24000), com ponto nos milhares (D-40).
      await expect(dialog.getByText("24.000,00 Kz").first()).toBeVisible();
      await expect(dialog.getByText("O plano começa assim que o pagamento chegar e o período de experiência termina nesse momento.")).toBeVisible();
      await dialog.getByLabel("Código promocional").fill("NAOEXISTE");
      await dialog.getByRole("button", { name: "Aplicar" }).click();
      await expect(dialog.getByText("Este código não é válido ou já terminou.")).toBeVisible();
      // Prazo da referência desde 04/12/2026 (D-24, E-06).
      await expect(dialog.getByText(/A referência vale 24 horas/)).toBeVisible();
      // Com a EasyPay desligada, a referência não se gera e nenhum pedido fica guardado.
      await dialog.getByRole("button", { name: "Gerar referência" }).click();
      await expect(page.getByText(PAYMENTS_UNAVAILABLE).first()).toBeVisible();
      await dialog.getByRole("button", { name: "Voltar" }).click();
      await expect(page.getByRole("region", { name: "Pedido por pagar" })).toHaveCount(0);

      await seedOrder(tenantId, userId);
      await page.reload();
      const card = page.getByRole("region", { name: "Pedido por pagar" });
      await expect(card.getByText(PAYMENTS_UNAVAILABLE)).toBeVisible();
      await expect(card.getByText("Compra: plano Pro, 3 meses")).toBeVisible();
      await expect(card.getByText("À espera de pagamento")).toBeVisible();
      await expect(page.getByRole("button", { name: "Escolher Pro" })).toBeDisabled();
      await expect(page.getByText("Já tem um pedido por pagar").first()).toBeVisible();

      await card.getByRole("button", { name: "Cancelar pedido" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Cancelar pedido" }).click();
      await expect(card).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Escolher Pro" })).toBeEnabled();
    });

    const second = `doc-${randomUUID()}`;
    await test.step("o trial termina (antecipado na base de testes)", async () => {
      const db = createPrismaClient(databaseUrl!);
      try {
        const scoped = scopedToTenant(db, tenantId);
        const first = (await scoped.document.findFirstOrThrow({ where: { id: documentId } })).data as StoredDocument;
        const draft = newDocument(second, { ...first.draft }, new Date().toISOString());
        await scoped.document.create({ data: { tenantId, id: second, ...documentColumns(draft) } });
        // O fim só pode chegar mais cedo (trigger), como acontece com um NIF que já teve trial.
        // A empresa acabou de ser criada: o trial passa a acabar no próprio início (a base não aceita antes).
        const { trialStartedAt } = await db.subscription.findUniqueOrThrow({ where: { tenantId } });
        await db.subscription.update({ where: { tenantId }, data: { trialEndsAt: trialStartedAt } });
      } finally {
        await db.$disconnect();
      }
    });

    await test.step("a faixa avisa e a página mostra a conta pausada", async () => {
      await page.goto("/app/subscription");
      await expect(page.getByRole("alert").filter({ hasText: SUBSCRIPTION_EXPIRED })).toBeVisible();
      await expect(page.getByText("Pausada", { exact: true })).toBeVisible();
      await expect(page.getByText(/O período de experiência terminou a .+ e a conta está pausada até regularizar/)).toBeVisible();
    });

    await test.step("tudo pausa: as páginas da empresa e a ajuda levam à página da conta pausada", async () => {
      for (const path of [`/app/invoices/${second}/edit`, "/app/dashboard", "/app/customers", "/app/reports", "/app/settings", "/app/help"]) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/app\/pausada$/);
      }
      await expect(page.getByText("A conta desta empresa está pausada", { exact: true })).toBeVisible();
      await expect(page.getByText(/O período de experiência terminou a .+\. Para continuar a usar a conta, pague um dos planos\./)).toBeVisible();
      await expect(page.getByText("Pausada", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Como volto a usar o VN INVOICE?" })).toBeVisible();
      await page.getByRole("link", { name: "Escolher plano" }).click();
      await expect(page).toHaveURL(/\/app\/subscription$/);
    });

    await test.step("descarregar e exportar também levam à conta pausada, sem emitir nada (D-20)", async () => {
      const pdf = await page.request.get(`/api/documents/${documentId}/pdf`);
      expect(new URL(pdf.url()).pathname).toBe("/app/pausada");
      expect(pdf.headers()["content-type"]).not.toContain("application/pdf");
      const csv = await page.request.get("/api/reports/documents?from=2026-01-01&to=2026-12-31");
      expect(new URL(csv.url()).pathname).toBe("/app/pausada");
      expect(csv.headers()["content-type"]).not.toContain("text/csv");
      for (const path of [`/api/documents/${documentId}/json`, "/api/reports/documents?formato=json"]) {
        const json = await page.request.get(path);
        expect(new URL(json.url()).pathname).toBe("/app/pausada");
      }
      const lookup = await page.request.post("/api/taxpayer-lookup", { data: { taxId: "!!" } });
      expect(lookup.status()).toBe(403);
      expect((await lookup.json()).reason).toBe(SUBSCRIPTION_EXPIRED);
      const db = createPrismaClient(databaseUrl!);
      try {
        const row = await scopedToTenant(db, tenantId).document.findFirstOrThrow({ where: { id: second } });
        expect(row.status).toBe("draft");
        expect(row.number).toBeNull();
      } finally {
        await db.$disconnect();
      }
    });

    await test.step("com a conta pausada, o pedido de um plano começa no pagamento", async () => {
      await page.goto("/app/subscription");
      await page.getByRole("tab", { name: "3 meses" }).click();
      await page.getByRole("button", { name: "Escolher Pro" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText("O plano começa assim que o pagamento chegar.")).toBeVisible();
      await dialog.getByRole("button", { name: "Voltar" }).click();
      await seedOrder(tenantId, userId);
      await page.reload();
      await expect(page.getByRole("region", { name: "Pedido por pagar" }).getByText("Compra: plano Pro, 3 meses")).toBeVisible();
    });

    await test.step("a conta pausada mostra o pedido e a conta pessoal continua", async () => {
      await page.goto("/app/pausada");
      await expect(page.getByText(/Tem um pedido do plano Pro por pagar/)).toBeVisible();
      await expect(page.getByRole("link", { name: "Ver o pedido" })).toBeVisible();
      await page.goto("/app/conta");
      await expect(page).toHaveURL(/\/app\/conta$/);
    });

    expect(errors).toEqual([]);
  });
});

/**
 * Fornecedor falso, só deste teste: a EasyPay está desligada nos e2e. Faz o papel da API (a referência e, depois,
 * a cobrança paga) para o servidor confirmar como em produção. Nada daqui chega a um serviço externo.
 */
function fakeProvider() {
  const charges = new Map<string, ProviderCharge>();
  const provider: SettlementProvider = {
    name: "fake-e2e",
    async createReferenceCharge(input) {
      const charge: ProviderCharge = {
        providerChargeId: randomUUID(),
        merchantTransactionId: input.merchantTransactionId,
        amount: input.amount,
        currency: "AOA",
        state: "pending",
        reference: { number: String(randomInt(100_000_000, 999_999_999)), entity: "00123", dueDate: new Date(Date.now() + 86_400_000).toISOString() },
        feeAmount: null,
      };
      charges.set(charge.providerChargeId, charge);
      return { ...charge };
    },
    async getCharge(id) {
      const charge = charges.get(id);
      return charge ? { ...charge } : null;
    },
    async findChargeByMerchantTransactionId(merchantTransactionId) {
      const found = [...charges.values()].find((c) => c.merchantTransactionId === merchantTransactionId);
      return found ? { ...found } : null;
    },
  };
  const pay = () => charges.forEach((c) => void (c.state = "paid"));
  return { provider, pay };
}

test.describe("pagamento confirmado com a página aberta", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-paid");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  // Ensaio real de 03/12/2026: o servidor confirmou 9 segundos depois do pagamento, mas a página continuou em
  // «À espera de pagamento». Agora pergunta de 5 em 5 segundos e mostra o plano sem o cliente recarregar.
  test("a página mostra «Pagamento recebido» e o plano activo sem recarregar", async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await registerWithCompany(page, account);
    const { tenantId, userId } = await seedProformaDraft(account, `delivered+paid-${randomUUID().slice(0, 8)}@resend.dev`);
    await putPlansOnSale(tenantId);

    const fake = fakeProvider();
    const db = createPrismaClient(databaseUrl!);
    try {
      const placed = await placeOrder(db, tenantId, userId, { planCode: "PRO", duration: "QUARTERLY" });
      expect(placed.ok, JSON.stringify(placed)).toBe(true);
      if (!placed.ok) return;
      const opened = await openAttempt(db, { tenantId, orderId: placed.orderId, userId, channel: "reference" });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      const attempt = await ensureReference(db, fake.provider, { tenantId, attemptId: opened.attempt.id, description: "Subscricao VN INVOICE" });

      await page.goto("/app/subscription");
      const card = page.getByRole("region", { name: "Pedido por pagar" });
      await expect(card.getByText(attempt.reference!.number)).toBeVisible();
      await expect(card.getByText("À espera de pagamento")).toBeVisible();
      await expect(page.getByText(/A compra de um plano abre quando/)).toHaveCount(0);

      // O cliente paga e o servidor confirma na «API» (o que o webhook ou a reconsulta fazem em produção).
      fake.pay();
      expect(await settleAttempt(db, fake.provider, { attemptId: attempt.id }, { audit: async () => {} })).toBe("paid");

      // Sem recarregar: a verificação de 5 em 5 segundos dá pelo pagamento.
      await expect(page.getByText("Pagamento recebido")).toBeVisible({ timeout: 12_000 });
      await expect(card).toHaveCount(0);
      await expect(page.getByText("Activa", { exact: true })).toBeVisible();
    } finally {
      await db.$disconnect();
    }
    expect(errors).toEqual([]);
  });
});
