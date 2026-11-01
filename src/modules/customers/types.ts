import type { PaymentMethodId, PaymentTermId } from "../invoicing/config/commercial-terms.ts";

/** Tipo de cliente. "self_billing" (autofacturação) fica registado mas sem efeitos fiscais até regras confirmadas. */
export type CustomerKind = "normal" | "self_billing";

/** Preferências aplicadas ao seleccionar o cliente no editor. Vazias = usar as da empresa. */
export type CustomerBillingPreferences = {
  paymentTermId?: PaymentTermId;
  paymentMethodId?: PaymentMethodId;
  /** Observações pré-preenchidas nos documentos deste cliente. */
  notes?: string;
  copies?: "original" | "duplicate" | "triplicate";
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
  mobile?: string;
  website?: string;
  postalCode?: string;
  /** Contacto preferencial (pessoa) na empresa cliente. */
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  /**
   * "IVA cativo" — campo observado no FactPlus (fonte secundária). Guardado apenas
   * como informação; NÃO altera cálculos até a regra legal ser confirmada (P-LEG-05).
   */
  vatWithheldFlag?: boolean;
  billing?: CustomerBillingPreferences;
  isDemo?: boolean;
};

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
