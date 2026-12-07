import { randomInt, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { createEmailVerificationToken } from "better-auth/api";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { EMPTY_COMPANY } from "../src/modules/company/domain/company-form.ts";
import { newDocument } from "../src/modules/documents/domain/lifecycle.ts";
import { writeDocument } from "../src/modules/documents/repository.ts";
import { scopedToTenant } from "../src/modules/tenancy/tenant-client.ts";
import { createInitialDraft, newLine } from "../src/modules/invoicing/domain/draft.ts";
import { todayInLuanda } from "../src/modules/invoicing/config/commercial-terms.ts";
import { e2eDatabaseUrl } from "./env.ts";
import { openEntitlements } from "../tests/support/entitlements.ts";

export const secret = process.env.BETTER_AUTH_SECRET;
/** A base descartável dos e2e (e2e/env.ts), a mesma que o servidor dos testes usa. */
export const databaseUrl = e2eDatabaseUrl();
export const canRun = Boolean(secret && databaseUrl);

/** Turnstile ligado no .env.local (em desenvolvimento, só com as chaves de teste oficiais da Cloudflare). */
export const captchaEnabled = process.env.TURNSTILE_ENABLED === "true";

/** Com o Turnstile ligado, espera pelo token do widget antes de enviar (sem ele, o formulário recusa). */
export async function waitForCaptcha(page: Page) {
  if (!captchaEnabled) return;
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveValue(/.+/, { timeout: 15_000 });
}

export type TestAccount = { email: string; password: string; name: string; company: string; taxId: string };

export function newTestAccount(prefix: string): TestAccount {
  return {
    email: `delivered+${prefix}-${randomUUID().slice(0, 8)}@resend.dev`,
    password: `E2e-${randomUUID()}`,
    name: "Pessoa de Teste E2E",
    company: `Empresa E2E ${randomUUID().slice(0, 6)}`,
    // NIF de teste (D-26): 10 dígitos a começar por 7, ao acaso.
    taxId: `7${randomInt(100_000_000, 1_000_000_000)}`,
  };
}

/**
 * Os e2e registam mais contas por hora do que o limite do Better Auth deixa ao mesmo IP. Na base descartável
 * dos e2e, um teste que precisa de mais registos limpa o contador antes.
 */
export async function resetSignUpRateLimit() {
  const db = createPrismaClient(databaseUrl!);
  try {
    await db.rateLimit.deleteMany({ where: { key: { endsWith: "|/sign-up/email" } } });
  } finally {
    await db.$disconnect();
  }
}

/** Registo pela página, confirmação com o mesmo token que vai no email, e empresa criada. Fica com sessão. */
export async function registerWithCompany(page: Page, account: TestAccount) {
  // Uma execução completa regista mais contas do que as 10 por hora que o mesmo IP pode (D-26).
  await resetSignUpRateLimit();
  await page.goto("/registar");
  await page.getByLabel("Nome", { exact: true }).fill(account.name);
  await page.getByLabel("NIF", { exact: true }).fill(account.taxId);
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Senha", { exact: true }).fill(account.password);
  await page.getByLabel("Repita a senha").fill(account.password);
  await page.getByRole("checkbox", { name: /Li e aceito os Termos e Condições/ }).check();
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText("Veja o seu email")).toBeVisible({ timeout: 20_000 }); // o registo envia o email antes de responder

  const token = await createEmailVerificationToken(secret!, account.email);
  await page.goto(`/api/auth/verify-email?token=${token}&callbackURL=/criar-empresa`);
  await expect(page).toHaveURL(/\/criar-empresa/);
  await page.getByLabel("Nome da empresa").fill(account.company);
  await expect(page.getByLabel("NIF", { exact: true })).toHaveValue(account.taxId);
  await page.getByRole("button", { name: "Começar" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

/**
 * Dados da empresa completos e um rascunho de pró-forma, gravados pelo mesmo caminho da app (o evento
 * «Criado» leva o nome de quem tem a sessão). Devolve a empresa e o id do rascunho.
 */
export async function seedProformaDraft(account: TestAccount, customerEmail: string): Promise<{ tenantId: string; userId: string; documentId: string }> {
  const db = createPrismaClient(databaseUrl!);
  const documentId = `doc-${randomUUID()}`;
  try {
    const user = await db.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });
    const tenantId = (await db.member.findFirstOrThrow({ where: { userId: user.id }, select: { organizationId: true } })).organizationId;
    const scoped = scopedToTenant(db, tenantId);
    // A empresa nasceu com o NIF do registo (D-26); aqui completam-se os restantes dados.
    const taxId = account.taxId;
    const company = {
      ...EMPTY_COMPANY,
      name: account.company,
      taxId,
      vatRegime: "general",
      address: "Rua de Teste, 1",
      province: "Luanda",
      municipality: "Luanda",
      phone: "+244 900 000 000",
      email: "delivered+empresa-e2e@resend.dev",
    };
    await scoped.companyProfile.update({ where: { tenantId }, data: { name: company.name, taxId, data: company as never } });
    const today = todayInLuanda();
    const draft = createInitialDraft(today, "PP", "l1");
    draft.documentType = "proforma";
    draft.customer = {
      id: "cli-e2e",
      name: "Cliente E2E, Lda",
      taxId: "5000000002",
      email: customerEmail,
      phone: "",
      address: "Avenida de Teste, 2",
      municipality: "Luanda",
      province: "Luanda",
      country: "AO",
    } as never;
    draft.lines = [{ ...newLine("l1"), description: "Serviço de teste E2E", quantity: "1", unitPrice: "25000", taxRateId: "IVA-RATE-01" }];
    const doc = newDocument(documentId, draft, new Date().toISOString());
    const writer = { tenantId, userId: user.id, userName: account.name, can: () => true, entitlements: openEntitlements() };
    await scoped.$transaction((tx) => writeDocument(tx, writer, doc, today));
    return { tenantId, userId: user.id, documentId };
  } finally {
    await db.$disconnect();
  }
}

/** Emite o rascunho pela página, como a pessoa faria, e confirma que o editor leva à página do documento. */
export async function issueProformaInPage(page: Page, documentId: string) {
  await page.goto(`/app/invoices/${documentId}/edit`);
  await page.getByRole("button", { name: "Emitir pró-forma" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Emitir", exact: true }).click();
  await expect(page.getByText(/Pró-forma PP \d{4}\/\d+ emitida/)).toBeVisible({ timeout: 20_000 });
  // No servidor de desenvolvimento, a primeira visita à página do documento ainda a compila (mais de 5 segundos).
  await expect(page).toHaveURL(new RegExp(`/app/invoices/${documentId}$`), { timeout: 20_000 });
  await expect(page.getByText(/PP \d{4}\/\d+/).first()).toBeVisible();
}

/**
 * Apaga a pessoa de teste. A empresa só sai se não tiver documentos: os emitidos não se apagam (por
 * desenho) e ficam na base descartável dos e2e até à execução seguinte, que a recria.
 */
export async function removeTestAccount(email: string) {
  const db = createPrismaClient(databaseUrl!);
  try {
    const user = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) return;
    const orgs = (await db.member.findMany({ where: { userId: user.id }, select: { organizationId: true } })).map((m) => m.organizationId);
    await db.user.delete({ where: { id: user.id } });
    for (const id of orgs) {
      const documents = await db.document.count({ where: { tenantId: id } });
      if (documents === 0) await db.organization.deleteMany({ where: { id, members: { none: {} } } });
    }
  } finally {
    await db.$disconnect();
  }
}
