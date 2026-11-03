// Suporte de ponta a ponta com o Chatwoot local (compose.chatwoot.yaml): o widget identifica a pessoa com a
// assinatura do servidor, o contacto leva só os atributos permitidos, uma mensagem chega à caixa, uma
// identidade forjada é recusada e a conversa sai do browser ao terminar a sessão.
// Precisa de CHATWOOT_ENABLED=true no .env.local e do Chatwoot ligado (npm run support:up); senão fica de fora.
// No fim, os contactos criados pelo teste saem do Chatwoot local.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { canRun, databaseUrl, newTestAccount, registerWithCompany, removeTestAccount } from "./helpers.ts";

const chatwootOn = process.env.CHATWOOT_ENABLED === "true" && Boolean(process.env.CHATWOOT_BASE_URL);

/** Consulta só de leitura à base do Chatwoot local, pelo contentor (nunca a de produção). */
function chatwootQuery(sql: string): string {
  return execFileSync(
    "docker",
    ["compose", "-p", "vn-invoice-chatwoot", "-f", "compose.chatwoot.yaml", "exec", "-T", "postgres", "psql", "-U", "postgres", "-d", "chatwoot_production", "-tAc", sql],
    { encoding: "utf8" },
  ).trim();
}

const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** A que contacto do Chatwoot pertence a sessão do widget (o cookie é um JWT com o source_id). */
function contactOf(cookie: string): string {
  const { source_id: sourceId } = JSON.parse(Buffer.from(cookie.split(".")[1], "base64url").toString("utf8")) as { source_id: string };
  return chatwootQuery(
    `select coalesce(c.identifier, '') from contact_inboxes ci join contacts c on c.id = ci.contact_id where ci.source_id = ${literal(sourceId)}`,
  );
}

/** Apaga contactos do Chatwoot local pelos ids, com as conversas, pelo próprio Chatwoot (rails runner). */
function destroyChatwootContacts(ids: number[]) {
  if (!ids.length) return;
  execFileSync(
    "docker",
    ["compose", "-p", "vn-invoice-chatwoot", "-f", "compose.chatwoot.yaml", "exec", "-T", "rails", "bundle", "exec", "rails", "runner",
      `Contact.where(id: ${JSON.stringify(ids)}).find_each(&:destroy!)`],
    { encoding: "utf8", stdio: ["ignore", "ignore", "inherit"] },
  );
}

async function chatwootReachable(): Promise<boolean> {
  try {
    const response = await fetch(`${process.env.CHATWOOT_BASE_URL}/api`, { signal: AbortSignal.timeout(5_000) });
    return response.ok;
  } catch {
    return false;
  }
}

function setUserResponse(page: Page) {
  return page.waitForResponse((r) => r.url().includes("/api/v1/widget/contact/set_user"), { timeout: 20_000 });
}

test.describe("suporte", () => {
  test.skip(!canRun || !chatwootOn, "sem BETTER_AUTH_SECRET, DATABASE_URL ou Chatwoot local ligado");
  const account = newTestAccount("e2e-sup");
  let lastContactBefore = 0;
  let startedAt = "";
  let userId = "";

  test.beforeAll(async () => {
    test.skip(!(await chatwootReachable()), "Chatwoot local desligado (npm run support:up)");
    lastContactBefore = Number(chatwootQuery("select coalesce(max(id), 0) from contacts"));
    startedAt = chatwootQuery("select now()::text");
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    await removeTestAccount(account.email);
    if (!startedAt) return;
    // Só o que este teste criou: o contacto identificado e os anónimos que o widget abriu entretanto.
    const ids = chatwootQuery(
      `select id from contacts where id > ${lastContactBefore} and created_at >= ${literal(startedAt)}::timestamptz ` +
        `and (identifier = ${literal(userId)} or (identifier is null and email is null and phone_number is null))`,
    )
      .split("\n")
      .filter(Boolean)
      .map(Number);
    destroyChatwootContacts(ids);
  });

  test("widget identificado, atributos mínimos, mensagem entregue, identidade forjada recusada", async ({ page }) => {
    // O widget carrega e fala com o Chatwoot local: mais tempo do que os outros testes.
    test.setTimeout(90_000);
    await registerWithCompany(page, account);
    const db = createPrismaClient(databaseUrl!);
    let tenantId: string;
    try {
      userId = (await db.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } })).id;
      tenantId = (await db.member.findFirstOrThrow({ where: { userId }, select: { organizationId: true } })).organizationId;
    } finally {
      await db.$disconnect();
    }

    await test.step("a página identifica a pessoa com a assinatura do servidor", async () => {
      const identified = setUserResponse(page);
      await page.goto("/app/help");
      expect((await identified).status()).toBe(200);
      await expect(page.getByText("Estamos aqui para ajudar")).toBeVisible();
      // A chave HMAC nunca chega ao browser.
      expect(await page.content()).not.toContain(process.env.CHATWOOT_HMAC_SECRET!);
    });

    await test.step("o contacto tem o id interno, o nome e só os atributos permitidos", async () => {
      await expect
        .poll(() => chatwootQuery(`select count(*) from contacts where identifier = ${literal(userId)}`), { timeout: 15_000 })
        .toBe("1");
      const row = chatwootQuery(
        `select c.name || '|' || coalesce(c.email, '') || '|' || c.custom_attributes::text || '|' || bool_and(ci.hmac_verified)::text ` +
          `from contacts c join contact_inboxes ci on ci.contact_id = c.id where c.identifier = ${literal(userId)} group by c.id`,
      );
      const [name, email, attributes, verified] = row.split("|");
      expect(name).toBe(account.name);
      expect(email).toBe("");
      expect(verified).toBe("true");
      const attrs = JSON.parse(attributes) as Record<string, string>;
      expect(Object.keys(attrs).sort()).toEqual(["empresa", "empresa_id", "papel"]);
      expect(attrs).toEqual({ empresa_id: tenantId, empresa: account.company, papel: "Proprietário" });
    });

    await test.step("uma mensagem escrita no widget chega à caixa do suporte", async () => {
      await page.getByRole("button", { name: "Abrir conversa" }).click();
      const widget = page.frameLocator("#chatwoot_live_chat_widget");
      const text = `Mensagem de teste E2E ${randomUUID().slice(0, 8)}`;
      // O widget abre no ecrã inicial; a conversa começa no botão dele.
      await widget.getByRole("button", { name: /Iniciar conversa/i }).click({ timeout: 15_000 });
      const box = widget.locator("textarea").first();
      await box.waitFor({ timeout: 15_000 });
      await box.fill(text);
      await box.press("Enter");
      await expect
        .poll(
          () =>
            chatwootQuery(
              `select count(*) from messages m join conversations cv on cv.id = m.conversation_id ` +
                `join contacts c on c.id = cv.contact_id where c.identifier = ${literal(userId)} and m.content = ${literal(text)}`,
            ),
          { timeout: 20_000 },
        )
        .toBe("1");
    });

    await test.step("uma identidade forjada é recusada pelo Chatwoot", async () => {
      const forged = `forjado-${randomUUID()}`;
      const refused = setUserResponse(page);
      await page.evaluate((id) => window.$chatwoot?.setUser(id, { name: "Intruso", identifier_hash: "0".repeat(64) }), forged);
      expect((await refused).status()).toBe(401);
      expect(chatwootQuery(`select count(*) from contacts where identifier = ${literal(forged)}`)).toBe("0");
    });

    await test.step("ao terminar a sessão, a conversa identificada sai do browser", async () => {
      const conversationCookie = async () => (await page.context().cookies()).find((c) => c.name === "cw_conversation")?.value;
      const before = await conversationCookie();
      expect(before).toBeTruthy();
      expect(contactOf(before!)).toBe(userId);
      await page.evaluate(() => window.$chatwoot?.toggle("close"));
      await page.getByRole("button", { name: /Menu da conta/ }).click();
      await page.getByRole("button", { name: "Terminar sessão" }).click();
      await expect(page).toHaveURL(/\/entrar/);
      // O SDK apaga a sessão da pessoa (reset) e, se ainda estiver carregado, abre logo uma anónima nova.
      const after = await conversationCookie();
      expect(after).not.toBe(before);
      if (after) expect(contactOf(after)).toBe("");
    });
  });
});
