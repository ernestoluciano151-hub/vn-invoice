/**
 * Normalização da exportação do FactPlus (data/import/factplus/factplus-export.json)
 * para os modelos do VN INVOICE. Funções puras, sem I/O — testadas com dados fictícios.
 *
 * Regras:
 * - Valores monetários "1.416.775,00 Kz" → decimal canónico "1416775.00".
 * - Taxas e motivos de isenção são mantidos como NOTAS informativas: não viram
 *   configuração fiscal (fonte secundária — INSTRUCOES_OBRIGATORIAS §4).
 * - Nada é inventado: campos ausentes ficam vazios.
 */
import type { Customer } from "../customers/types.ts";
import type { CatalogItem } from "../products/types.ts";
import type { PaymentMethodId, PaymentTermId } from "../invoicing/config/commercial-terms.ts";
import { parseDecimalInput } from "../invoicing/domain/money.ts";

type Raw = Record<string, unknown>;
const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const blank = (v: string) => (v === "-" ? "" : v);

/** "1.416.775,00 Kz" → "1416775"; inválido → null. */
export function parseFactplusMoney(v: unknown): string | null {
  const txt = s(v).replace(/\s*Kz$/i, "");
  return txt ? parseDecimalInput(txt) : null;
}

const TERMS: Record<string, PaymentTermId> = {
  "pronto pagamento": "immediate",
  "15 dias": "net15",
  "30 dias": "net30",
  "45 dias": "net45",
  "60 dias": "net60",
  "90 dias": "net90",
};

export function mapPaymentTerm(v: unknown): PaymentTermId | undefined {
  return TERMS[s(v).toLowerCase()];
}

export function mapPaymentMethod(v: unknown): PaymentMethodId | undefined {
  const t = s(v).toLowerCase();
  if (!t) return undefined;
  if (t.startsWith("transferência")) return "bank_transfer";
  if (t.includes("cartão")) return "card_tpa";
  if (t === "numerário") return "cash";
  return "other";
}

export function mapCopies(v: unknown): "original" | "duplicate" | "triplicate" | undefined {
  const t = s(v).toLowerCase();
  if (t === "original") return "original";
  if (t.includes("duplicado")) return "duplicate";
  if (t.includes("triplicado")) return "triplicate";
  return undefined;
}

export function normalizeCustomer(raw: Raw): Customer | null {
  const d = (raw.details ?? {}) as Raw;
  const c = (raw.contact ?? {}) as Raw;
  const p = (raw.prefs ?? {}) as Raw;
  const name = blank(s(d["Nome"])) || s(raw.name);
  if (!name) return null;
  const id = s(raw.id) || s(raw.href).split("/").pop() || name;
  const country = blank(s(d["País"])) || "Angola";
  const city = blank(s(d["Cidade"]));
  return {
    id: `fp-${id}`,
    name,
    taxId: blank(s(d["Contribuinte"])) || s(raw.taxId),
    email: blank(s(d["Email"])) || s(raw.email),
    phone: blank(s(d["Telefone"])) || s(raw.phone),
    mobile: blank(s(d["Telemóvel"])) || undefined,
    website: blank(s(d["Website"])) || undefined,
    postalCode: blank(s(d["Caixa Postal"])) || undefined,
    address: blank(s(d["Endereço"])),
    // No FactPlus "Cidade" contém a província para clientes angolanos.
    municipality: country === "Angola" ? "" : city,
    province: country === "Angola" ? city : "",
    country,
    kind: "normal",
    contactName: blank(s(c["Nome"])) || undefined,
    contactEmail: blank(s(c["Email"])) || undefined,
    contactPhone: blank(s(c["Telefone"])) || blank(s(c["Telemóvel"])) || undefined,
    billing: {
      paymentTermId: mapPaymentTerm(p["Vencimento"]),
      paymentMethodId: mapPaymentMethod(p["Meio de pagamento"]),
      notes: blank(s(p["Observações"])) || undefined,
      copies: mapCopies(p["Nº de cópias"]),
    },
  };
}

export function normalizeItem(raw: Raw): CatalogItem | null {
  const code = s(raw.code);
  const name = s(raw.description);
  const unitPrice = parseFactplusMoney(raw.unitPrice);
  if (!code || !name || unitPrice === null) return null;
  const unit = s(raw.unit);
  const exemption = blank(s(raw.exemptionReason));
  return {
    id: `fp-item-${s(raw.id) || code}`,
    code,
    name,
    type: unit === "Serviço" ? "service" : "product",
    unit: unit === "Serviço" ? "serviço" : "un",
    unitPrice,
    importedTaxNote: s(raw.tax) || undefined,
    importedExemptionNote: exemption || undefined,
    source: "factplus-import",
  };
}

export type ImportedCompany = {
  name: string;
  taxId: string;
  address: string;
  city: string;
  email: string;
  phone: string;
  defaultNotes: string;
  bankAccounts: { label: string; value: string }[];
};

export function normalizeCompany(raw: Raw): ImportedCompany | null {
  const a = (raw.account ?? {}) as Raw;
  const p = (raw.personalization ?? {}) as Raw;
  const name = s(a.name);
  if (!name) return null;
  const bankAccounts: { label: string; value: string }[] = [];
  for (const i of [1, 2, 3]) {
    const kind = s(p[`bankdata${i}`]);
    const custom = s(p[`bankdata_${i}`]);
    const value = s(p[`bankdata__${i}`]);
    if (value) bankAccounts.push({ label: kind === "Outro" ? custom || "Conta" : kind, value });
  }
  return {
    name,
    taxId: s(a.fid),
    address: s(a.address),
    city: s(a.city),
    email: s(a.email),
    phone: s(a.com),
    defaultNotes: s(p.observations),
    bankAccounts,
  };
}

export type FactplusNormalized = {
  exportedAt: string;
  company: ImportedCompany | null;
  customers: Customer[];
  catalog: CatalogItem[];
  skipped: { customers: number; items: number };
};

export function normalizeFactplusExport(raw: Raw): FactplusNormalized {
  const rawCustomers = Array.isArray(raw.customers) ? (raw.customers as Raw[]) : [];
  const rawItems = Array.isArray(raw.items) ? (raw.items as Raw[]) : [];
  const customers = rawCustomers.map(normalizeCustomer).filter((c): c is Customer => c !== null);
  const catalog = rawItems.map(normalizeItem).filter((i): i is CatalogItem => i !== null);
  return {
    exportedAt: s(raw.exportedAt),
    company: normalizeCompany((raw.company ?? {}) as Raw),
    customers: customers.sort((a, b) => a.name.localeCompare(b.name, "pt")),
    catalog: catalog.sort((a, b) => a.name.localeCompare(b.name, "pt")),
    skipped: { customers: rawCustomers.length - customers.length, items: rawItems.length - catalog.length },
  };
}
