import type { PaymentMethodId, PaymentTermId } from "../invoicing/config/commercial-terms.ts";
import type { DocumentCurrency } from "../exchange-rates/types.ts";

/** Tipo de cliente. "self_billing" (autofacturação) fica registado mas sem efeitos fiscais até regras confirmadas. */
export type CustomerKind = "normal" | "self_billing";

/** Preferências aplicadas ao seleccionar o cliente no editor. Vazias = usar as da empresa. */
export type CustomerBillingPreferences = {
  /** true (omissão) = usar as preferências da empresa; os campos abaixo são ignorados. */
  useAccountDefaults?: boolean;
  paymentTermId?: PaymentTermId;
  paymentMethodId?: PaymentMethodId;
  /** Observações pré-preenchidas nos documentos deste cliente. */
  notes?: string;
  copies?: "original" | "duplicate" | "triplicate";
  /**
   * Moeda de equivalência. USD/EUR só se aplicam à factura global: o documento é
   * emitido em kwanzas e mostra a equivalência ao câmbio de venda do BNA.
   */
  currency?: DocumentCurrency;
};

export type Customer = {
  id: string;
  name: string;
  /** NIF quando aplicável. Sem validação de formato até as regras angolanas serem confirmadas. */
  taxId: string;
  email: string;
  phone: string;
  address: string;
  municipality: string;
  province: string;
  country: string;
  kind?: CustomerKind;
  /** Autofacturação: tipo do documento de identificação do fornecedor (o número fica em `taxId`). */
  selfBillingDocType?: SelfBillingDocType;
  mobile?: string;
  website?: string;
  postalCode?: string;
  /** Contacto preferencial (pessoa) na empresa cliente. */
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactMobile?: string;
  fax?: string;
  /**
   * "IVA cativo" — campo observado no FactPlus (fonte secundária). Guardado apenas
   * como informação; NÃO altera cálculos até a regra legal ser confirmada (P-LEG-05).
   */
  vatWithheldFlag?: boolean;
  /** Percentagem de IVA cativo declarada (informativa, ver `vatWithheldFlag`). */
  vatWithheldPercent?: string;
  billing?: CustomerBillingPreferences;
  isDemo?: boolean;
  createdAt?: string;
  updatedAt?: string;
  source?: "demo" | "factplus-import" | "local";
};

/**
 * Tipos de documento de identificação aceites na autofacturação (observados no
 * FactPlus, fonte secundária). Sem efeito fiscal até as regras de autofacturação
 * serem confirmadas.
 */
export const SELF_BILLING_DOC_TYPES = [
  { id: "nif", label: "Número de identificação fiscal" },
  { id: "bi", label: "Bilhete de identidade" },
  { id: "resident_card", label: "Cartão de residente" },
  { id: "voter_card", label: "Cartão de eleitor" },
  { id: "driving_licence", label: "Carta de condução" },
  { id: "birth_record", label: "Assento de nascimento" },
] as const;

export type SelfBillingDocType = (typeof SELF_BILLING_DOC_TYPES)[number]["id"];

export const EMPTY_CUSTOMER: Omit<Customer, "id"> = {
  name: "",
  taxId: "",
  email: "",
  phone: "",
  address: "",
  municipality: "",
  province: "",
  country: "Angola",
  kind: "normal",
};

export function customerInitials(name: string): string {
  const words = name.replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

/**
 * Províncias de Angola (divisão político-administrativa em vigor desde 2024, 21 províncias).
 * Lista usada só para preenchimento de moradas — sem efeito fiscal.
 */
export const ANGOLA_PROVINCES = [
  "Bengo", "Benguela", "Bié", "Cabinda", "Cuando", "Cubango", "Cuanza Norte", "Cuanza Sul", "Cunene",
  "Huambo", "Huíla", "Icolo e Bengo", "Luanda", "Lunda Norte", "Lunda Sul", "Malanje", "Moxico",
  "Moxico Leste", "Namibe", "Uíge", "Zaire",
] as const;
