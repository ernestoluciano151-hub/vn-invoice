"use server";

/**
 * Dados de negócio da empresa activa no Postgres (Fase 3): configurações, clientes, artigos e documentos.
 * Cada acção passa pela guarda `tenantAction` (sessão, empresa da sessão, papel e permissão) e usa só o
 * cliente Prisma preso à empresa. As validações são as mesmas do domínio que o browser já corre.
 */
import type { Prisma } from "@/generated/prisma/client";
import {
  databaseErrorCode,
  failure,
  ok,
  tenantAction,
  NOT_ALLOWED,
  type ActionResult,
} from "@/lib/server/tenant-action";
import {
  EMPTY_COMPANY,
  LOGO_LIMITS,
  isCompanySettings,
  documentPrefsValues,
  emailMessageValues,
  profileValues,
  validateCompanyProfile,
  validateDocumentPrefs,
  validateEmailMessages,
} from "@/modules/company/domain/company-form";
import { fiscalChanges } from "@/modules/company/domain/fiscal-changes";
import { normalizeCompanyTaxId } from "@/modules/company/domain/tax-id";
import type { CompanySettings } from "@/modules/company/types";
import { formFromCustomer, validateCustomerForm } from "@/modules/customers/domain/customer-form";
import type { Customer } from "@/modules/customers/types";
import { NUMBER_TAKEN } from "@/modules/documents/domain/persistence";
import { seriesFor } from "@/modules/documents/domain/lifecycle";
import { Refused, documentColumns, writeDocuments } from "@/modules/documents/repository";
import { agtIssueEnvironment } from "@/modules/agt/emission/issue-mode";
import { isDeletedDraftRecord, isStoredDocument, type DeletedDraftRecord, type StoredDocument } from "@/modules/documents/stored";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";
import { prisma } from "@/lib/server/prisma";
import { enqueueSubscriptionExpired } from "@/lib/server/marketing";
import { recordAudit } from "@/modules/audit/recorder";
import { claimTrialTaxId } from "@/modules/subscriptions/store";
import { formFromItem, validateItemForm } from "@/modules/products/domain/item-form";
import type { CatalogItem } from "@/modules/products/types";

const json = (value: unknown) => value as Prisma.InputJsonValue;
const firstError = (errors: Record<string, string | undefined>) => Object.values(errors).find(Boolean);


/** As mensagens de email são opcionais; quando vêm, só texto. */
const isEmailMessages = (v: unknown) =>
  v === undefined || (typeof v === "object" && v !== null && Object.values(v).every((m) => m === undefined || typeof m === "string"));

const SAVE_FAILED = "Não foi possível guardar. Tente de novo dentro de momentos.";

const NIF_TAKEN = "Este NIF já está registado noutra empresa do VN INVOICE. Se a empresa é sua, fale connosco para recuperar o acesso.";
const DOCUMENT_LOCKED = "Um documento emitido não se altera nem se apaga.";

function logFailure(scope: string, error: unknown) {
  // Sem dados do pedido: só o código do erro. Em desenvolvimento, também a pilha, para se perceber a causa.
  console.error(`[dados] ${scope} falhou`, databaseErrorCode(error) ?? (error as Error)?.name);
  if (process.env.NODE_ENV === "development" && error instanceof Error) console.error(error.stack);
}

// ------------------------------------------------------------------------------------------------
// Empresa
// ------------------------------------------------------------------------------------------------


export async function loadCompany(): Promise<ActionResult<CompanySettings | null>> {
  const guard = await tenantAction("tenant", "view");
  if (!guard.ok) return guard;
  const row = await guard.value.db.companyProfile.findFirst();
  return ok(row && isCompanySettings(row.data) ? (row.data as CompanySettings) : null);
}

export async function saveCompany(company: CompanySettings): Promise<ActionResult> {
  const guard = await tenantAction("settings", "update");
  if (!guard.ok) return guard;
  if (!isCompanySettings(company)) return failure(SAVE_FAILED);
  const full: CompanySettings = { ...EMPTY_COMPANY, ...company, documents: { ...EMPTY_COMPANY.documents, ...company.documents } };
  const profileError = full.name.trim() ? firstError(validateCompanyProfile(profileValues(full))) : undefined;
  const prefsError = firstError(validateDocumentPrefs(documentPrefsValues(full)));
  const emailError = isEmailMessages(full.emailMessages) ? firstError(validateEmailMessages(emailMessageValues(full))) : SAVE_FAILED;
  if (profileError || prefsError || emailError) return failure(profileError ?? prefsError ?? emailError!);
  // data URL em base64: ~4/3 do tamanho do ficheiro.
  if (full.logoDataUrl && full.logoDataUrl.length > Math.ceil(LOGO_LIMITS.maxBytes * 1.4)) return failure("O logótipo é demasiado grande.");

  const { tenantId, userId } = guard.value;
  // Guardado sempre na mesma forma, para a unicidade não depender de maiúsculas ou espaços.
  const taxId = normalizeCompanyTaxId(full.taxId) || null;
  const columns = { name: full.name.trim(), taxId, data: json({ ...full, taxId: taxId ?? "" }) };
  try {
    // O perfil e o histórico fiscal (decisões de 04/11/2026, §5) mudam juntos: ou ficam os dois, ou nenhum.
    await prisma.$transaction(async (tx) => {
      const previous = await tx.companyProfile.findUnique({ where: { tenantId }, select: { data: true } });
      await tx.companyProfile.upsert({ where: { tenantId }, create: { tenantId, ...columns }, update: columns });
      const changes = fiscalChanges(previous?.data as Partial<CompanySettings> | null, { ...full, taxId: taxId ?? "" });
      if (changes.length > 0) await tx.companyFiscalChange.create({ data: { tenantId, changedBy: userId, changes } });
    });
  } catch (error) {
    if (databaseErrorCode(error) === "23505") return failure(NIF_TAKEN);
    logFailure("empresa", error);
    return failure(SAVE_FAILED);
  }
  // Um trial por NIF (D-08): o NIF fica com a primeira empresa que o grava.
  if (columns.taxId) {
    try {
      if (await claimTrialTaxId(prisma, tenantId, columns.taxId)) {
        await recordAudit({ action: "subscription.trial_ended_tax_id", tenantId, actorId: userId, targetType: "subscription", targetId: tenantId });
        await enqueueSubscriptionExpired(tenantId, new Date());
      }
    } catch (error) {
      logFailure("trial por NIF", error);
    }
  }
  return ok(undefined);
}

// ------------------------------------------------------------------------------------------------
// Clientes
// ------------------------------------------------------------------------------------------------

function isCustomer(v: unknown): v is Customer {
  const c = v as Partial<Customer>;
  return typeof v === "object" && v !== null && typeof c.id === "string" && c.id.length <= 100 && typeof c.name === "string" && typeof c.taxId === "string";
}

export async function loadCustomers(): Promise<ActionResult<Customer[]>> {
  const guard = await tenantAction("customer", "view");
  if (!guard.ok) return guard;
  const rows = await guard.value.db.customer.findMany({ orderBy: { name: "asc" } });
  return ok(rows.map((r) => r.data).filter(isCustomer));
}

export async function saveCustomer(customer: Customer): Promise<ActionResult> {
  const guard = await tenantAction("customer", "view");
  if (!guard.ok) return guard;
  if (!isCustomer(customer)) return failure(SAVE_FAILED);
  const { db, can } = guard.value;
  const exists = (await db.customer.count({ where: { id: customer.id } })) > 0;
  if (!can("customer", exists ? "update" : "create")) return failure(NOT_ALLOWED);

  const others = await db.customer.findMany({ where: { id: { not: customer.id }, taxId: { not: "" } }, select: { taxId: true } });
  const error = firstError(validateCustomerForm(formFromCustomer(customer), new Set(others.map((o) => o.taxId.toUpperCase()))));
  if (error) return failure(error);

  const columns = { name: customer.name.trim(), taxId: customer.taxId.trim(), data: json(customer) };
  try {
    await db.customer.upsert({
      where: { tenantId_id: { tenantId: guard.value.tenantId, id: customer.id } },
      create: { tenantId: guard.value.tenantId, id: customer.id, ...columns },
      update: columns,
    });
    return ok(undefined);
  } catch (e) {
    logFailure("cliente", e);
    return failure(SAVE_FAILED);
  }
}

export async function removeCustomer(id: string): Promise<ActionResult> {
  const guard = await tenantAction("customer", "delete");
  if (!guard.ok) return guard;
  await guard.value.db.customer.deleteMany({ where: { id: String(id) } });
  return ok(undefined);
}

// ------------------------------------------------------------------------------------------------
// Artigos e serviços
// ------------------------------------------------------------------------------------------------

function isCatalogItem(v: unknown): v is CatalogItem {
  const i = v as Partial<CatalogItem>;
  return typeof v === "object" && v !== null && typeof i.id === "string" && i.id.length <= 100 && typeof i.code === "string" && typeof i.name === "string";
}

export async function loadItems(): Promise<ActionResult<CatalogItem[]>> {
  const guard = await tenantAction("product", "view");
  if (!guard.ok) return guard;
  const rows = await guard.value.db.catalogItem.findMany({ orderBy: { code: "asc" } });
  return ok(rows.map((r) => r.data).filter(isCatalogItem));
}

export async function saveItem(item: CatalogItem): Promise<ActionResult> {
  const guard = await tenantAction("product", "view");
  if (!guard.ok) return guard;
  if (!isCatalogItem(item)) return failure(SAVE_FAILED);
  const { db, can, tenantId } = guard.value;
  const exists = (await db.catalogItem.count({ where: { id: item.id } })) > 0;
  if (!can("product", exists ? "update" : "create")) return failure(NOT_ALLOWED);

  const others = await db.catalogItem.findMany({ where: { id: { not: item.id } }, select: { code: true } });
  const error = firstError(validateItemForm(formFromItem(item), todayInLuanda(), new Set(others.map((o) => o.code.toLowerCase()))));
  if (error) return failure(error);

  const columns = { code: item.code.trim(), name: item.name.trim(), data: json(item) };
  try {
    await db.catalogItem.upsert({
      where: { tenantId_id: { tenantId, id: item.id } },
      create: { tenantId, id: item.id, ...columns },
      update: columns,
    });
    return ok(undefined);
  } catch (e) {
    if (databaseErrorCode(e) === "23505") return failure("Já existe um item com este código.");
    logFailure("artigo", e);
    return failure(SAVE_FAILED);
  }
}

export async function removeItem(id: string): Promise<ActionResult> {
  const guard = await tenantAction("product", "delete");
  if (!guard.ok) return guard;
  await guard.value.db.catalogItem.deleteMany({ where: { id: String(id) } });
  return ok(undefined);
}

// ------------------------------------------------------------------------------------------------
// Documentos
// ------------------------------------------------------------------------------------------------

export type DocumentsSnapshot = { documents: StoredDocument[]; deletedDrafts: DeletedDraftRecord[] };

export async function loadDocuments(): Promise<ActionResult<DocumentsSnapshot>> {
  const guard = await tenantAction("invoice", "view");
  if (!guard.ok) return guard;
  const { db } = guard.value;
  const [docs, deleted] = await Promise.all([
    db.document.findMany({ orderBy: { createdAt: "asc" } }),
    db.deletedDraft.findMany({ orderBy: { at: "asc" } }),
  ]);
  return ok({
    documents: docs.map((d) => d.data).filter(isStoredDocument),
    deletedDrafts: deleted.map((d) => d.data).filter(isDeletedDraftRecord),
  });
}

function documentFailure(scope: string, error: unknown): ActionResult<never> {
  if (error instanceof Refused) return failure(error.message);
  const code = databaseErrorCode(error);
  if (code === "23505") return failure(NUMBER_TAKEN);
  if (code === "42501") return failure(DOCUMENT_LOCKED);
  logFailure(scope, error);
  return failure(SAVE_FAILED);
}

/** Grava um ou mais documentos de uma vez (ex.: pró-forma convertida e factura nova): ou todos, ou nenhum. */
export async function saveDocuments(docs: StoredDocument[]): Promise<ActionResult<StoredDocument[]>> {
  const guard = await tenantAction("invoice", "view");
  if (!guard.ok) return guard;
  if (!Array.isArray(docs) || docs.length === 0 || docs.length > 50 || !docs.every(isStoredDocument)) return failure(SAVE_FAILED);
  if (new Set(docs.map((d) => d.id)).size !== docs.length) return failure(SAVE_FAILED);
  try {
    // Emissão fiscal só em homologação e só para as empresas do ensaio (D-41); em tudo o resto continua bloqueada.
    const writer = { ...guard.value, agtIssue: agtIssueEnvironment(process.env, guard.value.tenantId) };
    const saved = await guard.value.db.$transaction((tx) => writeDocuments(tx, writer, docs, todayInLuanda()));
    return ok(saved);
  } catch (error) {
    return documentFailure("documentos", error);
  }
}

/** Apaga um rascunho, guarda o registo com o motivo e actualiza os documentos ligados, numa só transacção. */
export async function deleteDraft(
  record: DeletedDraftRecord,
  related: StoredDocument[],
): Promise<ActionResult<{ record: DeletedDraftRecord; related: StoredDocument[] }>> {
  const guard = await tenantAction("invoice", "create");
  if (!guard.ok) return guard;
  if (!isDeletedDraftRecord(record) || !Array.isArray(related) || related.length > 50 || !related.every(isStoredDocument)) {
    return failure(SAVE_FAILED);
  }
  const { tenantId, userName } = guard.value;
  const stamped: DeletedDraftRecord = { ...record, actor: userName };
  try {
    const saved = await guard.value.db.$transaction(async (tx) => {
      const removed = await tx.document.deleteMany({ where: { id: record.documentId, status: "draft" } });
      if (removed.count !== 1) throw new Refused("Só um rascunho pode ser apagado.");
      await tx.deletedDraft.create({ data: { tenantId, id: stamped.id, documentId: stamped.documentId, at: new Date(stamped.at), data: json(stamped) } });
      return writeDocuments(tx, guard.value, related, todayInLuanda());
    });
    return ok({ record: stamped, related: saved });
  } catch (error) {
    return documentFailure("apagar rascunho", error);
  }
}

// ------------------------------------------------------------------------------------------------
// Importação dos dados guardados no navegador antes das contas (Fase 1, «importador do localStorage»)
// ------------------------------------------------------------------------------------------------

export type LocalDataPayload = {
  company?: CompanySettings | null;
  customers?: Customer[];
  items?: CatalogItem[];
  documents?: StoredDocument[];
  deletedDrafts?: DeletedDraftRecord[];
};

export type ImportSummary = {
  company: "imported" | "kept" | "nif_taken" | "none";
  customers: number;
  items: number;
  documents: number;
  skipped: number;
};

const MAX_IMPORT = 5000;

/**
 * Passa para a empresa activa o que estava neste navegador. Não substitui nada que já exista no servidor
 * (registos com o mesmo identificador, código ou número ficam de fora) e só aceita documentos numerados
 * sem valor fiscal (pró-formas): as facturas nunca foram emitidas no navegador.
 */
export async function importLocalData(payload: LocalDataPayload): Promise<ActionResult<ImportSummary>> {
  const guard = await tenantAction("settings", "update");
  if (!guard.ok) return guard;
  const { db, tenantId } = guard.value;
  const list = <T,>(value: unknown, valid: (v: unknown) => v is T): T[] => (Array.isArray(value) ? value.slice(0, MAX_IMPORT).filter(valid) : []);

  const customers = list(payload?.customers, isCustomer);
  const items = list(payload?.items, isCatalogItem);
  const deletedDrafts = list(payload?.deletedDrafts, isDeletedDraftRecord);
  const allDocs = list(payload?.documents, isStoredDocument);
  const documents = allDocs.filter((d) =>
    d.status === "draft" ? d.number === null : d.type === "proforma" && d.series === seriesFor(d.type, d.draft.issueDate) && d.number === `${d.series}/${d.sequence}`,
  );
  const received =
    (Array.isArray(payload?.customers) ? payload.customers.length : 0) +
    (Array.isArray(payload?.items) ? payload.items.length : 0) +
    (Array.isArray(payload?.documents) ? payload.documents.length : 0);

  let company: ImportSummary["company"] = "none";
  if (payload?.company && isCompanySettings(payload.company) && payload.company.name.trim()) {
    if (await db.companyProfile.findFirst()) company = "kept";
    else {
      const saved = await saveCompany(payload.company);
      company = saved.ok ? "imported" : "nif_taken";
    }
  }

  try {
    const [c, i, d] = await db.$transaction(async (tx) => {
      const c = await tx.customer.createMany({
        data: customers.map((x) => ({ tenantId, id: x.id, name: x.name.trim(), taxId: x.taxId.trim(), data: json(x) })),
        skipDuplicates: true,
      });
      const i = await tx.catalogItem.createMany({
        data: items.map((x) => ({ tenantId, id: x.id, code: x.code.trim(), name: x.name.trim(), data: json(x) })),
        skipDuplicates: true,
      });
      const d = await tx.document.createMany({
        data: documents.map((x) => ({ tenantId, id: x.id, ...documentColumns(x) })),
        skipDuplicates: true,
      });
      await tx.deletedDraft.createMany({
        data: deletedDrafts.map((x) => ({ tenantId, id: x.id, documentId: x.documentId, at: new Date(x.at), data: json(x) })),
        skipDuplicates: true,
      });
      return [c.count, i.count, d.count];
    });
    return ok({ company, customers: c, items: i, documents: d, skipped: received - c - i - d });
  } catch (error) {
    logFailure("importação", error);
    return failure("Não foi possível importar os dados. Nada foi alterado; tente de novo.");
  }
}
