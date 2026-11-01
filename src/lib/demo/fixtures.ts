/**
 * DADOS DE DEMONSTRAÇÃO — não representam empresas, clientes ou preços reais.
 * Servem apenas para desenvolver a interface até à Fase 3 (persistência).
 * Tudo o que vier daqui é assinalado na UI com o selo "Demonstração".
 */
import type { Customer } from "@/modules/customers/types";
import type { CatalogItem } from "@/modules/products/types";

export const DEMO_COMPANY = {
  name: "Empresa Demonstração, Lda",
  initials: "ED",
  taxId: null as string | null,
  city: "Luanda",
  country: "Angola",
};

export const DEMO_USER = {
  name: "Utilizador de demonstração",
  role: "Sessão local",
  initials: "UD",
};

export const DEMO_SERIES = [
  { id: "demo-series-a", code: "DEMO-A", label: "Série DEMO-A" },
] as const;

export const DEMO_CUSTOMERS: Customer[] = [
  {
    id: "demo-c1",
    name: "Cliente Demonstração A, Lda",
    taxId: "",
    email: "cliente.a@exemplo.invalid",
    phone: "",
    address: "Rua de exemplo, n.º 1",
    municipality: "Luanda",
    province: "Luanda",
    country: "Angola",
    isDemo: true,
  },
  {
    id: "demo-c2",
    name: "Cliente Demonstração B (consumidor final)",
    taxId: "",
    email: "",
    phone: "",
    address: "",
    municipality: "",
    province: "",
    country: "Angola",
    isDemo: true,
  },
];

export const DEMO_CATALOG: CatalogItem[] = [
  { id: "demo-p1", code: "SRV-DEMO-01", type: "service", name: "Serviço de consultoria (demo)", unit: "hora", unitPrice: "15000" },
  { id: "demo-p2", code: "SRV-DEMO-02", type: "service", name: "Instalação técnica (demo)", unit: "serviço", unitPrice: "45000" },
  { id: "demo-p3", code: "PRD-DEMO-01", type: "product", name: "Equipamento de exemplo (demo)", unit: "un", unitPrice: "120000" },
];
