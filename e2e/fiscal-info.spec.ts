// «Informação fiscal» (F9, docs/agt/plano-homologacao.md passo 4): a etiqueta da AGT na lista e a secção no detalhe.
// Consulta na AGT (F8): o selo «Válido com penalização», a marca «Em revisão» depois de um E93 e, fora do ensaio, sem
// o botão «Consultar na AGT».
// Correcção do rejeitado (F7): fora do ensaio (empresa fora de AGT_TRIAL_TENANT_IDS) o botão «Corrigir» não aparece,
// as notas de crédito e débito ficam bloqueadas (D3) e um rascunho de correcção aparece ligado nos dois sentidos.
// npm run test:e2e -- e2e/fiscal-info.spec.ts (lê .env.local; base e servidor descartáveis dos e2e).
//
// Nada sai para a AGT: a série «TESTFT…», o pedido e a resposta são dados de teste escritos aqui na base descartável,
// pelas mesmas transições que a tarefa de submissão usa (os triggers da base conferem cada passo). A resposta tem a
// forma da documentação AGT-FE e NÃO veio da AGT.
import { randomInt, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../src/lib/server/prisma-factory.ts";
import { AGT_ORIGIN_REJECTED, createCorrection, newDocument } from "../src/modules/documents/domain/lifecycle.ts";
import { isStoredDocument } from "../src/modules/documents/stored.ts";
import { documentColumns } from "../src/modules/documents/repository.ts";
import type { StoredDocument } from "../src/modules/documents/stored.ts";
import { createInitialDraft, newLine } from "../src/modules/invoicing/domain/draft.ts";
import { toLineInput } from "../src/modules/invoicing/domain/validate.ts";
import { issuanceTotals } from "../src/modules/fiscal-engine/issuance.ts";
import { todayInLuanda } from "../src/modules/invoicing/config/commercial-terms.ts";
import { scopedToTenant } from "../src/modules/tenancy/tenant-client.ts";
import { agtDocumentColumns } from "../src/modules/agt/series/allocator.ts";
import { parseSeriesFEResult } from "../src/modules/agt/series/series-result.ts";
import { allocateAgtNumber, recordSeriesRequest, storeAuthorisedSeries } from "../src/modules/agt/series/series-repository.ts";
import { canRun, databaseUrl, newTestAccount, registerWithCompany, removeTestAccount, type TestAccount } from "./helpers.ts";

const REQUEST_ID = `2026${randomInt(10_000_000_000, 99_999_999_999)}`;

/** Série de teste e duas facturas: uma rejeitada pela «AGT» de teste e outra ainda por enviar. */
async function seedAgtInvoices(account: TestAccount): Promise<{ rejected: string; pending: string; rejectedNo: string; validated: string }> {
  const db = createPrismaClient(databaseUrl!);
  try {
    const user = await db.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });
    const tenantId = (await db.member.findFirstOrThrow({ where: { userId: user.id }, select: { organizationId: true } })).organizationId;
    const scoped = scopedToTenant(db, tenantId);
    const nif = account.taxId;
    const today = todayInLuanda();
    const year = Number(today.slice(0, 4));
    const seriesCode = `TESTFT${randomInt(100_000, 999_999)}`;
    const requestBody = { fixture: "TEST", taxRegistrationNumber: nif, seriesYear: year, documentType: "FT", establishmentNumber: "SEDE", seriesContingencyIndicator: "N" };
    const responseBody = { fixture: "TEST", seriesFEResult: { seriesCode, authorizedQuantity: 10, firstDocumentNo: 1, lastDocumentNo: 10 } };
    const seriesId = await scoped.$transaction(async (tx) => {
      const request = await recordSeriesRequest(tx, tenantId, {
        service: "solicitarSerie",
        environment: "homologation",
        submissionUuid: randomUUID(),
        requestedBy: user.id,
        requestBody,
        outcome: "ok",
        httpStatus: 200,
        responseBody,
      });
      const row = await storeAuthorisedSeries(tx, tenantId, {
        requestId: request.id,
        environment: "homologation",
        taxRegistrationNumber: nif,
        seriesYear: year,
        documentType: "FT",
        establishmentNumber: "SEDE",
        contingency: false,
        result: parseSeriesFEResult(responseBody),
      });
      return row.id;
    });

    const issue = () =>
      scoped.$transaction(async (tx) => {
        const allocation = await allocateAgtNumber(tx, seriesId, { tenantId, taxRegistrationNumber: nif, internalType: "invoice", documentDate: today, environment: "homologation" });
        const draft = createInitialDraft(today, "FT", "l1");
        draft.customer = { id: "cli-e2e", name: "Cliente E2E, Lda", taxId: "5000000002", email: "", phone: "", address: "Avenida de Teste, 2", municipality: "Luanda", province: "Luanda", country: "Angola" } as never;
        draft.lines = [{ ...newLine("l1"), description: "Serviço de teste E2E", quantity: "1", unitPrice: "10000", taxRateId: "IVA-RATE-01" }];
        const n = Number(allocation.number);
        const now = new Date().toISOString();
        const doc: StoredDocument = {
          ...newDocument(`doc-${randomUUID()}`, draft, now),
          status: "issued",
          series: `FT ${seriesCode}`,
          sequence: n,
          number: `FT ${seriesCode}/${n}`,
          issuedAt: now,
          totals: issuanceTotals(draft.lines.map(toLineInput), today).totals,
        };
        await tx.document.create({ data: { tenantId, id: doc.id, ...documentColumns(doc), ...agtDocumentColumns(allocation) } });
        return { id: doc.id, documentNo: allocation.documentNo };
      });
    const rejected = await issue();
    const pending = await issue();

    // O mesmo caminho da tarefa: pedido por enviar, recebido com requestID, resultado com o documento inválido.
    const submission = await scoped.agtSubmission.create({
      data: { tenantId, environment: "homologation", taxRegistrationNumber: nif, submissionUuid: randomUUID(), requestBody: { fixture: "TEST" }, status: "to_send", nextActionAt: new Date() },
    });
    await scoped.agtSubmissionDocument.create({ data: { tenantId, submissionId: submission.id, documentId: rejected.id, documentNo: rejected.documentNo } });
    await scoped.agtSubmissionEvent.create({ data: { tenantId, submissionId: submission.id, service: "registarFactura", requestBody: { fixture: "TEST" }, outcome: "ok", httpStatus: 200, responseBody: { requestID: REQUEST_ID } } });
    await scoped.agtSubmission.update({ where: { tenantId_id: { tenantId, id: submission.id } }, data: { status: "to_poll", requestId: REQUEST_ID, sendAttempts: 1 } });
    await scoped.document.update({ where: { tenantId_id: { tenantId, id: rejected.id } }, data: { agtState: "submitted" } });
    await scoped.agtSubmissionEvent.create({ data: { tenantId, submissionId: submission.id, service: "obterEstado", requestBody: { fixture: "TEST" }, outcome: "ok", httpStatus: 200, responseBody: { fixture: "TEST" } } });
    await scoped.agtSubmission.update({ where: { tenantId_id: { tenantId, id: submission.id } }, data: { status: "done", resultCode: 1, pollAttempts: 1 } });
    await scoped.agtSubmissionDocument.update({
      where: { tenantId_submissionId_documentId: { tenantId, submissionId: submission.id, documentId: rejected.id } },
      data: { documentStatus: "I", errors: [{ code: "E12", description: "lineNumber", documentNo: rejected.documentNo, raw: { fixture: "TEST" } }] },
    });
    await scoped.document.update({ where: { tenantId_id: { tenantId, id: rejected.id } }, data: { agtState: "rejected" } });

    // F8: um validado em que a consulta respondeu P, e um E93 no que ainda não saiu (consultas gravadas como a tarefa).
    const validated = await issue();
    await scoped.document.update({ where: { tenantId_id: { tenantId, id: validated.id } }, data: { agtState: "submitted" } });
    await scoped.document.update({ where: { tenantId_id: { tenantId, id: validated.id } }, data: { agtState: "validated" } });
    const check = { environment: "homologation", origin: "automatic", requestBody: { fixture: "TEST" }, outcome: "ok", httpStatus: 200 };
    await scoped.agtDocumentCheck.create({
      data: { tenantId, documentId: validated.id, documentNo: validated.documentNo, ...check, responseBody: { fixture: "TEST", validationStatus: "P" }, decision: "validated", validationStatus: "P" },
    });
    await scoped.agtDocumentCheck.create({
      data: { tenantId, documentId: pending.id, documentNo: pending.documentNo, ...check, httpStatus: 400, outcome: "agt_error", responseBody: { fixture: "TEST" }, decision: "unknown" },
    });
    return { rejected: rejected.id, pending: pending.id, rejectedNo: rejected.documentNo, validated: validated.id };
  } finally {
    await db.$disconnect();
  }
}

/** Rascunho de correcção do rejeitado, gravado como o detalhe o grava (o document_guard confere a ligação). */
async function seedCorrectionDraft(account: TestAccount, rejectedId: string, rejectedNo: string): Promise<string> {
  const db = createPrismaClient(databaseUrl!);
  try {
    const user = await db.user.findUniqueOrThrow({ where: { email: account.email }, select: { id: true } });
    const tenantId = (await db.member.findFirstOrThrow({ where: { userId: user.id }, select: { organizationId: true } })).organizationId;
    const scoped = scopedToTenant(db, tenantId);
    return await scoped.$transaction(async (tx) => {
      const row = await tx.document.findFirstOrThrow({ where: { id: rejectedId } });
      if (!isStoredDocument(row.data)) throw new Error("documento rejeitado ilegível");
      const r = createCorrection(row.data, rejectedNo, `doc-${randomUUID()}`, new Date().toISOString(), todayInLuanda());
      if (!r.ok) throw new Error(r.reasons.join(" "));
      await tx.document.create({ data: { tenantId, id: r.value.correction.id, ...documentColumns(r.value.correction) } });
      await tx.document.update({ where: { tenantId_id: { tenantId, id: rejectedId } }, data: documentColumns(r.value.rejected) });
      return r.value.correction.id;
    });
  } finally {
    await db.$disconnect();
  }
}

test.describe("informação fiscal da AGT", () => {
  test.skip(!canRun, "sem BETTER_AUTH_SECRET ou DATABASE_URL");
  const account = newTestAccount("e2e-fiscal");

  test.afterAll(async () => {
    await removeTestAccount(account.email);
  });

  test("a lista mostra o estado na AGT e o detalhe explica o que aconteceu", async ({ page }) => {
    await registerWithCompany(page, account);
    const seeded = await seedAgtInvoices(account);

    await test.step("lista: etiqueta da AGT em cada documento com número da AGT", async () => {
      await page.goto("/app/invoices");
      const rejectedRow = page.getByRole("row").filter({ hasText: seeded.rejectedNo });
      await expect(rejectedRow.getByText("Rejeitado", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("A aguardar submissão", { exact: true })).toBeVisible();
    });

    await test.step("detalhe do rejeitado: estado, ambiente de testes, pedido e erro oficial", async () => {
      await page.goto(`/app/invoices/${seeded.rejected}`);
      const card = page.getByRole("region", { name: "Informação fiscal" });
      await expect(card).toBeVisible({ timeout: 20_000 });
      await expect(card.getByText("Rejeitado", { exact: true })).toBeVisible();
      await expect(card.getByText("Ambiente de testes da AGT")).toBeVisible();
      await expect(card.getByText(seeded.rejectedNo)).toBeVisible();
      await expect(card.getByText(`Pedido n.º ${REQUEST_ID}`)).toBeVisible();
      await expect(card.getByText("E12: lineNumber")).toBeVisible();
      await expect(card.getByText("Enviado à AGT")).toBeVisible();
      await expect(card.getByText("Estado consultado na AGT")).toBeVisible();
      await expect(card.getByText(/fixture/)).toHaveCount(0);
      await card.getByRole("button", { name: "Dúvidas sobre a informação fiscal" }).click();
      await expect(page.getByRole("dialog").getByText("O documento foi rejeitado. E agora?")).toBeVisible();
    });

    await test.step("detalhe do que ainda não saiu, com E93 na consulta: fica à espera e em revisão", async () => {
      await page.goto(`/app/invoices/${seeded.pending}`);
      const card = page.getByRole("region", { name: "Informação fiscal" });
      await expect(card.getByText("A aguardar submissão", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(card.getByText("Em revisão", { exact: true })).toBeVisible();
      await expect(card.getByText(/Vamos rever o caso/)).toBeVisible();
      await expect(card.getByText("Consultado na AGT: documento desconhecido")).toBeVisible();
      await expect(card.getByText("Envios à AGT")).toHaveCount(0);
    });

    await test.step("validado com P: selo de penalização e, fora do ensaio, sem o botão Consultar na AGT", async () => {
      await page.goto(`/app/invoices/${seeded.validated}`);
      const card = page.getByRole("region", { name: "Informação fiscal" });
      await expect(card.getByText("Validado pela AGT", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(card.getByText("Válido com penalização", { exact: true })).toBeVisible();
      await expect(card.getByText(/mais de 24 horas de atraso/)).toBeVisible();
      await expect(card.getByText("Consultado na AGT: válido com penalização")).toBeVisible();
      await expect(card.getByRole("button", { name: "Consultar na AGT" })).toHaveCount(0);
      await card.getByRole("button", { name: "Dúvidas sobre a informação fiscal" }).click();
      await expect(page.getByRole("dialog").getByText("O que é «Válido com penalização»?")).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("rejeitado fora do ensaio: sem botão Corrigir e sem notas de crédito ou débito (D3)", async () => {
      await page.goto(`/app/invoices/${seeded.rejected}`);
      const card = page.getByRole("region", { name: "Informação fiscal" });
      await expect(card.getByText("Rejeitado", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("button", { name: "Corrigir com um documento novo" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Criar nota de crédito" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Criar nota de débito" })).toBeDisabled();
      await expect(page.getByText(AGT_ORIGIN_REJECTED)).toBeVisible();
    });

    await test.step("rascunho de correcção: ligado ao rejeitado nos dois sentidos", async () => {
      const correctionId = await seedCorrectionDraft(account, seeded.rejected, seeded.rejectedNo);
      await page.goto(`/app/invoices/${seeded.rejected}`);
      const card = page.getByRole("region", { name: "Informação fiscal" });
      await expect(card.getByText("Corrigido por")).toBeVisible({ timeout: 20_000 });
      await card.getByRole("link", { name: "Rascunho de correcção" }).click();
      await expect(page).toHaveURL(new RegExp(`/app/invoices/${correctionId}$`));
      await expect(page.getByText("Corrige o documento rejeitado")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("link", { name: seeded.rejectedNo })).toBeVisible();
    });
  });
});
