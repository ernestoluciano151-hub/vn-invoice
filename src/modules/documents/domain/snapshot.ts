/**
 * Dados da empresa usados nos documentos: verificação antes de emitir e cópia
 * congelada no documento emitido.
 */
import { profileValues, validateCompanyProfile } from "../../company/domain/company-form.ts";
import type { CompanySettings } from "../../company/types.ts";
import type { CompanySnapshot } from "../stored.ts";

const FIELD_LABELS: Record<string, string> = {
  name: "nome",
  taxId: "NIF",
  vatRegime: "regime de IVA",
  address: "endereço",
  province: "província",
  municipality: "município",
  phone: "telefone",
  email: "email",
  website: "website",
  fax: "fax",
};

/** Campos da empresa em falta ou inválidos, em texto simples (ex.: ["NIF", "telefone"]). */
export function companyIssueErrors(company: CompanySettings): string[] {
  const errors = validateCompanyProfile(profileValues(company));
  return Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([field]) => FIELD_LABELS[field] ?? field);
}

export function companySnapshot(company: CompanySettings): CompanySnapshot {
  return {
    name: company.name.trim(),
    taxId: company.taxId.trim(),
    address: company.address.trim(),
    municipality: company.municipality.trim(),
    province: company.province,
    country: company.country,
    phone: company.phone.trim(),
    email: company.email.trim(),
    website: company.website?.trim() || undefined,
    logoDataUrl: company.logoDataUrl,
    bankAccounts: company.bankAccounts.map((b) => ({ ...b })),
    footer: company.documents.footer?.trim() || undefined,
  };
}
