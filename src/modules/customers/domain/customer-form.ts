/**
 * Cadastro de clientes — lógica do formulário (passo 2 do fluxo de facturação).
 *
 * Obrigatórios (decisão do responsável, a partir do FactPlus): tipo, IVA cativo,
 * nome, endereço e província/cidade. O NIF é OPCIONAL: sem NIF o cliente é
 * consumidor final e é comunicado à AGT como "999999999" (DE 683/25, Anexo I).
 * Nenhum destes campos altera cálculos fiscais.
 */
import type { PaymentMethodId, PaymentTermId } from "../../invoicing/config/commercial-terms.ts";
import type { DocumentCurrency } from "../../exchange-rates/types.ts";
import {
  ANGOLA_PROVINCES,
  SELF_BILLING_DOC_TYPES,
  type Customer,
  type CustomerBillingPreferences,
  type CustomerKind,
  type SelfBillingDocType,
} from "../types.ts";

/** NIF genérico do consumidor final na facturação electrónica — nunca é escrito pelo utilizador. */
export const CONSUMER_FINAL_TAX_ID = "999999999";

export type CustomerFormValues = {
  kind: CustomerKind;
  selfBillingDocType: SelfBillingDocType | "";
  vatWithheld: "no" | "yes";
  vatWithheldPercent: string;
  name: string;
  taxId: string;
  address: string;
  postalCode: string;
  website: string;
  country: string;
  province: string; // Angola
  municipality: string; // cidade/município (obrigatório fora de Angola)
  email: string;
  phone: string;
  mobile: string;
  fax: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  contactMobile: string;
  useAccountDefaults: boolean;
  copies: NonNullable<CustomerBillingPreferences["copies"]>;
  paymentTermId: PaymentTermId;
  paymentMethodId: PaymentMethodId;
  currency: DocumentCurrency;
  notes: string;
};

export type CustomerFormField = keyof CustomerFormValues;
export type CustomerFormErrors = Partial<Record<CustomerFormField, string>>;

export const EMPTY_CUSTOMER_FORM: CustomerFormValues = {
  kind: "normal",
  selfBillingDocType: "",
  vatWithheld: "no",
  vatWithheldPercent: "",
  name: "",
  taxId: "",
  address: "",
  postalCode: "",
  website: "",
  country: "Angola",
  province: "",
  municipality: "",
  email: "",
  phone: "",
  mobile: "",
  fax: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  contactMobile: "",
  useAccountDefaults: true,
  copies: "duplicate",
  paymentTermId: "net15",
  paymentMethodId: "bank_transfer",
  currency: "AOA",
  notes: "",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+0-9 ()-]{6,25}$/;
const TAX_ID = /^[A-Za-z0-9-]{1,50}$/; // customerTaxID AGT: 1–50 caracteres; sem regra de formato confirmada

export function isAngola(country: string): boolean {
  return country.trim().toLowerCase() === "angola";
}

/** Sem NIF/número de documento = consumidor final. */
export function isConsumerFinal(c: Pick<Customer, "taxId" | "kind">): boolean {
  return c.kind !== "self_billing" && !c.taxId.trim();
}

function max(e: CustomerFormErrors, field: CustomerFormField, value: string, limit: number) {
  if (value.trim().length > limit) e[field] = `Máximo de ${limit} caracteres.`;
}

export function validateCustomerForm(values: CustomerFormValues, existingTaxIds: ReadonlySet<string>): CustomerFormErrors {
  const e: CustomerFormErrors = {};
  const selfBilling = values.kind === "self_billing";

  if (!values.name.trim()) e.name = "Indique o nome ou denominação social.";
  else max(e, "name", values.name, 200);

  if (selfBilling && !values.selfBillingDocType) e.selfBillingDocType = "Seleccione o tipo de documento.";
  const taxId = values.taxId.trim();
  if (!taxId) {
    if (selfBilling) e.taxId = "Indique o número do documento.";
  } else if (taxId === CONSUMER_FINAL_TAX_ID) {
    e.taxId = "Para consumidor final deixe este campo em branco.";
  } else if (!TAX_ID.test(taxId)) {
    e.taxId = "Use apenas letras, números e hífen (máx. 50).";
  } else if (existingTaxIds.has(taxId.toUpperCase())) {
    e.taxId = "Já existe um cliente com este número.";
  }

  if (values.vatWithheld === "yes") {
    const p = values.vatWithheldPercent.trim();
    if (!/^\d{1,3}$/.test(p) || Number(p) < 1 || Number(p) > 100) e.vatWithheldPercent = "Indique uma percentagem entre 1 e 100.";
  }

  if (!values.address.trim()) e.address = "Indique o endereço.";
  else max(e, "address", values.address, 120);
  max(e, "postalCode", values.postalCode, 20);
  max(e, "website", values.website, 200);

  if (!values.country.trim()) e.country = "Indique o país.";
  if (isAngola(values.country)) {
    if (!(ANGOLA_PROVINCES as readonly string[]).includes(values.province)) e.province = "Seleccione a província.";
    max(e, "municipality", values.municipality, 100);
  } else if (!values.municipality.trim()) {
    e.municipality = "Indique a cidade.";
  } else {
    max(e, "municipality", values.municipality, 100);
  }

  for (const f of ["email", "contactEmail"] as const) {
    if (values[f].trim() && !EMAIL.test(values[f].trim())) e[f] = "Email inválido.";
  }
  for (const f of ["phone", "mobile", "fax", "contactPhone", "contactMobile"] as const) {
    if (values[f].trim() && !PHONE.test(values[f].trim())) e[f] = "Número inválido.";
  }
  max(e, "contactName", values.contactName, 120);
  if (!values.useAccountDefaults) max(e, "notes", values.notes, 200);
  return e;
}

const opt = (v: string) => (v.trim() ? v.trim() : undefined);

export function customerFromForm(values: CustomerFormValues, id: string, now: string, previous?: Customer): Customer {
  const angola = isAngola(values.country);
  const selfBilling = values.kind === "self_billing";
  return {
    id,
    kind: values.kind,
    selfBillingDocType: selfBilling && values.selfBillingDocType ? values.selfBillingDocType : undefined,
    vatWithheldFlag: values.vatWithheld === "yes",
    vatWithheldPercent: values.vatWithheld === "yes" ? values.vatWithheldPercent.trim() : undefined,
    name: values.name.trim(),
    taxId: values.taxId.trim().toUpperCase(),
    address: values.address.trim(),
    postalCode: opt(values.postalCode),
    website: opt(values.website),
    country: angola ? "Angola" : values.country.trim(),
    province: angola ? values.province : "",
    municipality: values.municipality.trim(),
    email: values.email.trim(),
    phone: values.phone.trim(),
    mobile: opt(values.mobile),
    fax: opt(values.fax),
    contactName: opt(values.contactName),
    contactEmail: opt(values.contactEmail),
    contactPhone: opt(values.contactPhone),
    contactMobile: opt(values.contactMobile),
    billing: values.useAccountDefaults
      ? { useAccountDefaults: true }
      : {
          useAccountDefaults: false,
          copies: values.copies,
          paymentTermId: values.paymentTermId,
          paymentMethodId: values.paymentMethodId,
          currency: values.currency,
          notes: opt(values.notes),
        },
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    source: previous?.source ?? "local",
  };
}

export function formFromCustomer(c: Customer): CustomerFormValues {
  const b = c.billing;
  const useDefaults = !b || b.useAccountDefaults !== false;
  return {
    ...EMPTY_CUSTOMER_FORM,
    kind: c.kind ?? "normal",
    selfBillingDocType: c.selfBillingDocType ?? "",
    vatWithheld: c.vatWithheldFlag ? "yes" : "no",
    vatWithheldPercent: c.vatWithheldPercent ?? "",
    name: c.name,
    taxId: c.taxId,
    address: c.address,
    postalCode: c.postalCode ?? "",
    website: c.website ?? "",
    country: c.country || "Angola",
    province: c.province,
    municipality: c.municipality,
    email: c.email,
    phone: c.phone,
    mobile: c.mobile ?? "",
    fax: c.fax ?? "",
    contactName: c.contactName ?? "",
    contactEmail: c.contactEmail ?? "",
    contactPhone: c.contactPhone ?? "",
    contactMobile: c.contactMobile ?? "",
    useAccountDefaults: useDefaults,
    copies: b?.copies ?? EMPTY_CUSTOMER_FORM.copies,
    paymentTermId: b?.paymentTermId ?? EMPTY_CUSTOMER_FORM.paymentTermId,
    paymentMethodId: b?.paymentMethodId ?? EMPTY_CUSTOMER_FORM.paymentMethodId,
    currency: b?.currency ?? EMPTY_CUSTOMER_FORM.currency,
    notes: b?.notes ?? "",
  };
}

export function selfBillingDocLabel(id: SelfBillingDocType | undefined): string | null {
  return SELF_BILLING_DOC_TYPES.find((d) => d.id === id)?.label ?? null;
}
