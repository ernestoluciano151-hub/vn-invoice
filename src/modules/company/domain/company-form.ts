/**
 * Configurações da empresa: validação dos dados que aparecem nos documentos.
 * Obrigatórios (como no FactPlus): nome, NIF, regime de IVA, endereço, província e telefone.
 */
import { CONSUMER_FINAL_TAX_ID } from "../../customers/domain/customer-form.ts";
import { ANGOLA_PROVINCES } from "../../customers/types.ts";
import { RULE_VAT_EXEMPT } from "../../fiscal-engine/catalog/catalog-v1.ts";
import type { IsoDate } from "../../fiscal-engine/domain/types.ts";
import { itemTaxOptions } from "../../products/domain/item-form.ts";
import { MAX_BANK_ACCOUNTS, VAT_REGIMES, type BankAccount, type CompanySettings } from "../types.ts";

export type CompanyProfileValues = Pick<
  CompanySettings,
  "name" | "taxId" | "vatRegime" | "address" | "province" | "municipality" | "phone" | "email"
> & { website: string; fax: string };

export type DocumentPrefsValues = CompanySettings["documents"] & { notes: string; footer: string; bankAccounts: BankAccount[] };

export type FormErrors = Record<string, string | undefined>;

export function isCompanySettings(v: unknown): v is CompanySettings {
  const c = v as Partial<CompanySettings>;
  return typeof v === "object" && v !== null && c.id === "company" && typeof c.name === "string" && typeof c.taxId === "string";
}

export const EMPTY_COMPANY: CompanySettings = {
  id: "company",
  name: "",
  taxId: "",
  vatRegime: "",
  address: "",
  province: "",
  municipality: "",
  country: "Angola",
  phone: "",
  email: "",
  documents: { copies: "duplicate", paymentTermId: "net15", paymentMethodId: "bank_transfer" },
  bankAccounts: [],
  defaultTaxRuleId: RULE_VAT_EXEMPT,
  updatedAt: "",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+0-9 ()-]{6,25}$/;
const TAX_ID = /^[A-Za-z0-9-]{1,50}$/;
const BANK_VALUE = /^[A-Za-z0-9 .\-/]{1,56}$/;

function tooLong(v: string | undefined, n: number) {
  return (v ?? "").trim().length > n ? `Use no máximo ${n} caracteres.` : undefined;
}

export function profileValues(c: CompanySettings): CompanyProfileValues {
  return {
    name: c.name,
    taxId: c.taxId,
    vatRegime: c.vatRegime,
    address: c.address,
    province: c.province,
    municipality: c.municipality,
    phone: c.phone,
    email: c.email,
    website: c.website ?? "",
    fax: c.fax ?? "",
  };
}

export function validateCompanyProfile(v: CompanyProfileValues): FormErrors {
  const e: FormErrors = {};
  if (!v.name.trim()) e.name = "Indique o nome da empresa.";
  else e.name = tooLong(v.name, 200);
  const nif = v.taxId.trim();
  if (!nif) e.taxId = "Indique o NIF da empresa.";
  else if (nif === CONSUMER_FINAL_TAX_ID || !TAX_ID.test(nif)) e.taxId = "Este NIF não parece válido. Use só letras, números e hífen.";
  if (!VAT_REGIMES.some((r) => r.id === v.vatRegime)) e.vatRegime = "Escolha o regime de IVA da empresa.";
  if (!v.address.trim()) e.address = "Indique o endereço.";
  else e.address = tooLong(v.address, 120);
  if (!(ANGOLA_PROVINCES as readonly string[]).includes(v.province)) e.province = "Escolha a província.";
  e.municipality = tooLong(v.municipality, 100);
  if (!v.phone.trim()) e.phone = "Indique um telefone de contacto.";
  else if (!PHONE.test(v.phone.trim())) e.phone = "Este número não parece válido.";
  if (v.email.trim() && !EMAIL.test(v.email.trim())) e.email = "Este email não parece válido.";
  if (v.fax.trim() && !PHONE.test(v.fax.trim())) e.fax = "Este número não parece válido.";
  e.website = tooLong(v.website, 200);
  return clean(e);
}

export function applyProfile(c: CompanySettings, v: CompanyProfileValues, now: string): CompanySettings {
  return {
    ...c,
    name: v.name.trim(),
    taxId: v.taxId.trim().toUpperCase(),
    vatRegime: v.vatRegime,
    address: v.address.trim(),
    province: v.province,
    municipality: v.municipality.trim(),
    phone: v.phone.trim(),
    email: v.email.trim(),
    website: v.website.trim() || undefined,
    fax: v.fax.trim() || undefined,
    updatedAt: now,
  };
}

export function documentPrefsValues(c: CompanySettings): DocumentPrefsValues {
  return { ...c.documents, notes: c.documents.notes ?? "", footer: c.documents.footer ?? "", bankAccounts: c.bankAccounts };
}

export function validateDocumentPrefs(v: DocumentPrefsValues): FormErrors {
  const e: FormErrors = { notes: tooLong(v.notes, 200), footer: tooLong(v.footer, 200) };
  if (v.bankAccounts.length > MAX_BANK_ACCOUNTS) e.bankAccounts = `Pode indicar até ${MAX_BANK_ACCOUNTS} contas.`;
  v.bankAccounts.forEach((b, i) => {
    if (!b.value.trim()) e[`bank${i}`] = "Indique o número ou retire esta conta.";
    else if (!BANK_VALUE.test(b.value.trim())) e[`bank${i}`] = "Use só letras, números e espaços (até 56).";
    if (b.kind === "other" && !b.label?.trim()) e[`bankLabel${i}`] = "Diga a que se refere (ex.: nome do banco).";
    else if (b.kind === "other") e[`bankLabel${i}`] = tooLong(b.label, 30);
  });
  return clean(e);
}

export function applyDocumentPrefs(c: CompanySettings, v: DocumentPrefsValues, now: string): CompanySettings {
  return {
    ...c,
    documents: {
      copies: v.copies,
      paymentTermId: v.paymentTermId,
      paymentMethodId: v.paymentMethodId,
      notes: v.notes.trim() || undefined,
      footer: v.footer.trim() || undefined,
    },
    bankAccounts: v.bankAccounts.map((b) => ({
      kind: b.kind,
      value: b.value.trim().toUpperCase(),
      label: b.kind === "other" ? b.label?.trim() : undefined,
    })),
    updatedAt: now,
  };
}

/** O mesmo limite da mensagem escrita no momento do envio. */
export const EMAIL_MESSAGE_MAX = 1000;

export type EmailMessageValues = { documents: string; receipts: string };

export function emailMessageValues(c: CompanySettings): EmailMessageValues {
  return { documents: c.emailMessages?.documents ?? "", receipts: c.emailMessages?.receipts ?? "" };
}

export function validateEmailMessages(v: EmailMessageValues): FormErrors {
  return clean({ documents: tooLong(v.documents, EMAIL_MESSAGE_MAX), receipts: tooLong(v.receipts, EMAIL_MESSAGE_MAX) });
}

export function applyEmailMessages(c: CompanySettings, v: EmailMessageValues, now: string): CompanySettings {
  const documents = v.documents.trim() || undefined;
  const receipts = v.receipts.trim() || undefined;
  return { ...c, emailMessages: documents || receipts ? { documents, receipts } : undefined, updatedAt: now };
}

/** Texto que aparece já escrito ao enviar: o dos recibos para um recibo, o dos documentos para o resto. */
export function defaultEmailMessage(c: CompanySettings, kind: "receipt" | "document"): string {
  return (kind === "receipt" ? c.emailMessages?.receipts : c.emailMessages?.documents) ?? "";
}

/** A taxa predefinida tem de ser uma das regras activas oferecidas no cadastro de itens. */
export function isAllowedDefaultTax(ruleId: string, date: IsoDate): boolean {
  return itemTaxOptions(date).some((r) => r.id === ruleId);
}

/**
 * Aviso (não bloqueia): só os sujeitos passivos do regime geral liquidam IVA na
 * factura (CIVA arts. 34.º, n.º 4, e 35.º, n.º 1 — registo IVA-REG-GER-03).
 */
export function vatRegimeWarning(regime: CompanySettings["vatRegime"], ruleTreatment: string | undefined): string | null {
  if (ruleTreatment !== "subject" || regime === "" || regime === "general") return null;
  return "A sua empresa está registada num regime em que não se liquida IVA na factura. Confirme a taxa com o seu contabilista.";
}

/** Logótipo: PNG ou JPEG até 300 KB e até 550 × 420 px (limites observados no FactPlus). */
export const LOGO_LIMITS = { maxBytes: 300 * 1024, maxWidth: 550, maxHeight: 420, types: ["image/png", "image/jpeg"] } as const;

export function validateLogo(file: { type: string; size: number }, dims?: { width: number; height: number }): string | null {
  if (!(LOGO_LIMITS.types as readonly string[]).includes(file.type)) return "Use uma imagem PNG ou JPEG.";
  if (file.size > LOGO_LIMITS.maxBytes) return "A imagem tem mais de 300 KB. Reduza-a e tente de novo.";
  if (dims && (dims.width > LOGO_LIMITS.maxWidth || dims.height > LOGO_LIMITS.maxHeight)) {
    return `A imagem tem ${dims.width} × ${dims.height} px. O máximo é ${LOGO_LIMITS.maxWidth} × ${LOGO_LIMITS.maxHeight} px.`;
  }
  return null;
}

function clean(e: FormErrors): FormErrors {
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as FormErrors;
}
