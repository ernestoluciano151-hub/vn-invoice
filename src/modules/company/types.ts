import type { PaymentMethodId, PaymentTermId } from "../invoicing/config/commercial-terms.ts";

/** Tipos de dados bancários impressos nos documentos (observados no FactPlus). */
export const BANK_ACCOUNT_KINDS = [
  { id: "iban", label: "IBAN" },
  { id: "nib", label: "NIB" },
  { id: "swift", label: "SWIFT/BIC" },
  { id: "other", label: "Outro" },
] as const;

export type BankAccountKind = (typeof BANK_ACCOUNT_KINDS)[number]["id"];

export type BankAccount = {
  kind: BankAccountKind;
  /** Nome a mostrar quando `kind` é "other" (ex.: banco). */
  label?: string;
  value: string;
};

export const MAX_BANK_ACCOUNTS = 3;

/** Regimes de IVA do Código do IVA (arts. 60.º, 62.º e 69.º-A; registo IVA-REG-*). */
export const VAT_REGIMES = [
  { id: "general", label: "Regime Geral" },
  { id: "simplified", label: "Regime Simplificado" },
  { id: "exclusion", label: "Regime de Exclusão" },
] as const;

export type VatRegime = (typeof VAT_REGIMES)[number]["id"];

/**
 * Dados da empresa emitente e preferências por omissão dos documentos.
 * O regime de IVA identifica a empresa; o tratamento de cada venda continua a ser
 * declarado no item (P-TEN-02, P-TEN-05).
 */
export type CompanySettings = {
  id: "company";
  name: string;
  taxId: string;
  /** Vazio até o utilizador o indicar. */
  vatRegime: VatRegime | "";
  address: string;
  province: string;
  municipality: string;
  country: "Angola";
  phone: string;
  email: string;
  website?: string;
  fax?: string;
  /** Imagem do logótipo como data URL (PNG ou JPEG). */
  logoDataUrl?: string;
  documents: {
    notes?: string;
    footer?: string;
    copies: "original" | "duplicate" | "triplicate";
    paymentTermId: PaymentTermId;
    paymentMethodId: PaymentMethodId;
  };
  bankAccounts: BankAccount[];
  /** Texto que já aparece escrito ao enviar um documento por email; pode mudar-se antes de cada envio. */
  emailMessages?: { documents?: string; receipts?: string };
  /** Taxa de IVA sugerida ao criar um item (regra activa do Fiscal Engine). */
  defaultTaxRuleId: string;
  updatedAt: string;
};
