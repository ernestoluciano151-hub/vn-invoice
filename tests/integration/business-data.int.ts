// Tabelas de negócio na base de testes (doc. 08: R-02 isolamento, numeração concorrente, imutabilidade).
// npm run db:test:prepare && npm run test:integration. Sem TEST_DATABASE_URL, fica de fora.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { databaseErrorCode } from "../../src/lib/server/database-error.ts";
import { EMPTY_COMPANY } from "../../src/modules/company/domain/company-form.ts";
import type { CompanySettings } from "../../src/modules/company/types.ts";
import { issueDocument, newDocument, cancelDocument } from "../../src/modules/documents/domain/lifecycle.ts";
import { companySnapshot } from "../../src/modules/documents/domain/snapshot.ts";
import { documentColumns, writeDocument, writeDocuments, Refused } from "../../src/modules/documents/repository.ts";
import type { StoredDocument } from "../../src/modules/documents/stored.ts";
import { scopedToTenant } from "../../src/modules/tenancy/tenant-client.ts";
import { calculateDocument } from "../../src/modules/invoicing/domain/calculate.ts";
import { documentTaxRates } from "../../src/modules/invoicing/config/document-tax-rates.ts";
import { toLineInput } from "../../src/modules/invoicing/domain/validate.ts";
import type { InvoiceDraft } from "../../src/modules/invoicing/domain/draft.ts";
import { openEntitlements } from "../support/entitlements.ts";

/** Os totais que o editor mostra e envia (a mesma fachada do Fiscal Engine, com as taxas activas). */
const editorTotals = (d: StoredDocument) => calculateDocument(d.draft.lines.map(toLineInput), documentTaxRates(d.draft.issueDate, d.draft.issueDate));

const url = process.env.TEST_DATABASE_URL;
const TODAY = "2026-11-03";
const NOW = "2026-11-03T10:00:00.000Z";

/** Empresa completa, para a emissão não ser bloqueada pelos dados em falta. */
const company = (taxId: string): CompanySettings => ({
  ...EMPTY_COMPANY,
  name: "Empresa de Teste",
  taxId,
  vatRegime: "general",
  address: "Rua de Teste, 1",
  province: "Luanda",
  municipality: "Luanda",
  phone: "+244 900 000 000",
});

const draft = (type: "proforma" | "invoice" = "proforma"): InvoiceDraft =>
  ({
    documentType: type,
    issueDate: TODAY,
    dueDate: TODAY,
    customer: null,
    lines: [],
    notes: "",
  }) as unknown as InvoiceDraft;

const asJson = (doc: StoredDocument) => documentColumns(doc).data;
const fullAccess = (tenantId: string) => ({ tenantId, userId: "user-ana", userName: "Ana Teste", can: () => true, entitlements: openEntitlements() });

async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => {
    assert.equal(databaseErrorCode(error), code, `esperado ${code}, veio ${databaseErrorCode(error)}: ${(error as Error).message}`);
    return true;
  });
}

describe("tabelas de negócio", { skip: !url && "sem TEST_DATABASE_URL" }, () => {
  let base: PrismaClient;
  const A = `negocio-a-${randomUUID()}`;
  const B = `negocio-b-${randomUUID()}`;
  const nifA = `5${randomInt(100_000_000, 1_000_000_000)}`;

  before(async () => {
    base = createPrismaClient(url!);
    for (const id of [A, B]) {
      await base.organization.create({ data: { id, name: id, slug: id, createdAt: new Date() } });
    }
    await scopedToTenant(base, A).companyProfile.create({
      data: { tenantId: A, name: "A", taxId: nifA, data: company(nifA) as never },
    });
    await scopedToTenant(base, B).companyProfile.create({
      data: { tenantId: B, name: "B", taxId: `${nifA}9`, data: company(`${nifA}9`) as never },
    });
  });

  after(async () => {
    // A base de testes é descartável: as empresas com documentos numerados ficam (não se apagam, de propósito).
    await base?.$disconnect();
  });

  test("clientes e artigos: B não lê, não altera e não apaga os de A; o mesmo id pode existir nas duas", async () => {
    const a = scopedToTenant(base, A);
    const b = scopedToTenant(base, B);
    await a.customer.create({ data: { tenantId: A, id: "cli-1", name: "Cliente de A", taxId: "", data: { id: "cli-1" } } });
    await a.catalogItem.create({ data: { tenantId: A, id: "art-1", code: "X1", name: "Artigo de A", data: { id: "art-1" } } });
    await b.customer.create({ data: { tenantId: B, id: "cli-1", name: "Cliente de B", taxId: "", data: { id: "cli-1" } } });

    assert.deepEqual((await b.customer.findMany()).map((c) => c.name), ["Cliente de B"]);
    assert.equal(await b.catalogItem.findFirst({ where: { id: "art-1" } }), null);
    assert.equal((await b.customer.updateMany({ where: { name: "Cliente de A" }, data: { name: "Mudado por B" } })).count, 0);
    assert.equal((await b.catalogItem.deleteMany({ where: { id: "art-1" } })).count, 0);
    await assert.rejects(b.customer.findMany({ where: { tenantId: A } }), /tenantId diferente/);
    assert.equal((await a.customer.findFirstOrThrow({ where: { id: "cli-1" } })).name, "Cliente de A");
  });

  test("dados da empresa: B não vê os de A e não pode usar o NIF de A", async () => {
    const b = scopedToTenant(base, B);
    const own = await b.companyProfile.findMany();
    assert.deepEqual(own.map((p) => p.tenantId), [B]);
    await rejectsWith(b.companyProfile.update({ where: { tenantId: B }, data: { taxId: nifA } }), "23505");
  });

  test("10 emissões em simultâneo na mesma série dão 10 números seguidos e distintos", async () => {
    const a = scopedToTenant(base, A);
    const drafts = Array.from({ length: 10 }, () => newDocument(`doc-${randomUUID()}`, draft(), NOW));
    for (const d of drafts) await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });

    // Cada browser calculou o mesmo número (PP 2026/1); o servidor atribui o seguinte livre a cada um.
    const results = await Promise.all(
      drafts.map((d) => {
        const r = issueDocument(d, { all: [], today: TODAY, now: NOW, companyErrors: [], company: companySnapshot(company(nifA)), totals: editorTotals(d) });
        assert.ok(r.ok);
        return a.$transaction((tx) => writeDocument(tx, fullAccess(A), r.value, TODAY));
      }),
    );
    const numbers = results.map((d) => d.sequence).sort((x, y) => x! - y!);
    assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const rows = await a.document.findMany({ where: { series: "PP 2026" } });
    assert.equal(new Set(rows.map((r) => r.number)).size, 10);
    assert.ok(rows.every((r) => (r.data as StoredDocument).number === r.number));
    // O evento da emissão leva o nome de quem tem a sessão, não o que o browser escreveu.
    assert.ok(rows.every((r) => (r.data as StoredDocument).history.at(-1)?.actor === "Ana Teste"));
  });

  test("um número repetido na série é recusado pela base de dados", async () => {
    const a = scopedToTenant(base, A);
    const issued = (await a.document.findFirstOrThrow({ where: { series: "PP 2026", sequence: 1 } })).data as StoredDocument;
    const copy: StoredDocument = { ...issued, id: `doc-${randomUUID()}` };
    await rejectsWith(a.document.create({ data: { tenantId: A, id: copy.id, ...documentColumns(copy) } }), "23505");
  });

  test("a factura continua bloqueada no servidor, mesmo que o browser a tente emitir", async () => {
    const a = scopedToTenant(base, A);
    const d = newDocument(`doc-${randomUUID()}`, draft("invoice"), NOW);
    await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });
    const forged: StoredDocument = { ...d, status: "issued", series: "FT 2026", sequence: 1, number: "FT 2026/1", issuedAt: NOW };
    await assert.rejects(a.$transaction((tx) => writeDocument(tx, fullAccess(A), forged, TODAY)), Refused);
    // Sem permissão de emitir, nem a pró-forma passa.
    const p = newDocument(`doc-${randomUUID()}`, draft(), NOW);
    await a.document.create({ data: { tenantId: A, id: p.id, ...documentColumns(p) } });
    const r = issueDocument(p, { all: [], today: TODAY, now: NOW, companyErrors: [], company: companySnapshot(company(nifA)), totals: editorTotals(p) });
    assert.ok(r.ok);
    await assert.rejects(a.$transaction((tx) => writeDocument(tx, { tenantId: A, userId: "user-ana", userName: "Ana Teste", can: () => false, entitlements: openEntitlements() }, r.value, TODAY)), Refused);
  });

  test("documento numerado: os dados fiscais não mudam e a linha não se apaga; a anulação passa uma vez", async () => {
    const a = scopedToTenant(base, A);
    const row = await a.document.findFirstOrThrow({ where: { series: "PP 2026", sequence: 2 } });
    const issued = row.data as StoredDocument;

    const changed = { ...issued, draft: { ...issued.draft, notes: "alterada depois de emitida" } };
    await rejectsWith(a.document.updateMany({ where: { id: issued.id }, data: { data: asJson(changed) } }), "42501");
    await rejectsWith(a.document.deleteMany({ where: { id: issued.id } }), "42501");
    // Sem CASCADE, o Postgres recusa logo (a tabela é referenciada pelo arquivo dos PDFs); com CASCADE, o trigger.
    await rejectsWith(base.$executeRawUnsafe(`truncate "document"`), "0A000");
    await rejectsWith(base.$executeRawUnsafe(`truncate "document" cascade`), "42501");

    const cancelled = cancelDocument(issued, "Cliente desistiu da proposta", NOW);
    assert.ok(cancelled.ok);
    const [saved] = await a.$transaction((tx) => writeDocuments(tx, fullAccess(A), [cancelled.value], TODAY));
    assert.equal(saved.status, "cancelled");
    const back = { ...saved, status: "issued" as const };
    await rejectsWith(a.document.updateMany({ where: { id: issued.id }, data: { status: "issued", data: asJson(back) } }), "42501");
  });

  test("um rascunho apaga-se; as colunas têm de coincidir com o registo", async () => {
    const a = scopedToTenant(base, A);
    const d = newDocument(`doc-${randomUUID()}`, draft(), NOW);
    await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });
    await rejectsWith(a.document.updateMany({ where: { id: d.id }, data: { type: "invoice" } }), "23514");
    assert.equal((await a.document.deleteMany({ where: { id: d.id } })).count, 1);
  });

  test("B não lê, não emite e não apaga documentos de A", async () => {
    const b = scopedToTenant(base, B);
    const ofA = await base.document.findFirstOrThrow({ where: { tenantId: A, status: "draft" } });
    assert.equal(await b.document.findFirst({ where: { id: ofA.id } }), null);
    assert.equal((await b.document.deleteMany({ where: { id: ofA.id } })).count, 0);
    // Gravar com o id de um documento de A cria um rascunho novo em B; o de A fica igual.
    const mine = newDocument(ofA.id, draft(), NOW);
    await b.$transaction((tx) => writeDocument(tx, fullAccess(B), mine, TODAY));
    assert.equal((await base.document.findFirstOrThrow({ where: { tenantId: A, id: ofA.id } })).updatedAt.getTime(), ofA.updatedAt.getTime());
  });
  test("emissão: os totais congelados são os do servidor; totais adulterados são recusados sem gastar número", async () => {
    const a = scopedToTenant(base, A);
    const withLine = (): InvoiceDraft =>
      ({
        ...draft(),
        lines: [{ key: "L1", catalogItemId: null, code: "", description: "Serviço", unit: "un", quantity: "2", unitPrice: "1000", discountPercent: "0", taxRateId: "IVA-RATE-01", exemptionCode: null }],
      }) as InvoiceDraft;
    const d = newDocument(`doc-${randomUUID()}`, withLine(), NOW);
    await a.document.create({ data: { tenantId: A, id: d.id, ...documentColumns(d) } });
    const before = await a.document.count({ where: { status: "issued" } });
    const r = issueDocument(d, { all: [], today: TODAY, now: NOW, companyErrors: [], company: companySnapshot(company(nifA)), totals: editorTotals(d) });
    assert.ok(r.ok);
    // O browser diz que não há IVA: o servidor recalcula, vê 14% e recusa.
    const tampered = { ...r.value, totals: { ...r.value.totals!, taxTotal: "0.00", total: r.value.totals!.netTotal, lines: r.value.totals!.lines.map((l) => ({ ...l, tax: "0.00", total: l.base })) } };
    await assert.rejects(a.$transaction((tx) => writeDocument(tx, fullAccess(A), tampered, TODAY)), (e: unknown) => e instanceof Refused && /mudaram/.test(e.message));
    assert.equal(await a.document.count({ where: { status: "issued" } }), before);
    assert.equal(await a.documentPdf.count({ where: { documentId: d.id } }), 0);

    const [saved] = await a.$transaction((tx) => writeDocuments(tx, fullAccess(A), [r.value], TODAY));
    assert.equal(saved.status, "issued");
    assert.equal(saved.totals!.taxTotal, "280.00");
    assert.equal(saved.totals!.total, "2280.00");
  });
});
