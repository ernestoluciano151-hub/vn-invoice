"use client";

import { useCallback } from "react";
import { createLocalCollection } from "@/lib/use-local-collection";
import { EMPTY_COMPANY } from "@/modules/company/domain/company-form";
import type { CompanySettings } from "@/modules/company/types";

const useStore = createLocalCollection<CompanySettings>(
  "vn-invoice:company:v1",
  (v): v is CompanySettings => typeof v === "object" && v !== null && (v as CompanySettings).id === "company",
);

/** Configurações da empresa guardadas neste navegador até à base de dados (Fase 3). */
export function useCompanySettings() {
  const { records, upsert } = useStore();
  const saved = records[0];
  // Preenche campos novos com os valores por omissão (registos gravados antes de existirem).
  const company: CompanySettings = saved
    ? { ...EMPTY_COMPANY, ...saved, documents: { ...EMPTY_COMPANY.documents, ...saved.documents } }
    : EMPTY_COMPANY;
  const save = useCallback((next: CompanySettings) => upsert(next), [upsert]);
  return { company, isConfigured: Boolean(saved?.name), save };
}
