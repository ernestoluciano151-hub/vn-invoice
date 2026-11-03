"use client";

import { useCallback } from "react";
import { loadCompany, saveCompany } from "@/app/app/data-actions";
import { createServerStore } from "@/lib/use-server-store";
import { EMPTY_COMPANY } from "@/modules/company/domain/company-form";
import type { CompanySettings } from "@/modules/company/types";

const store = createServerStore<CompanySettings | null>(loadCompany, null);

/** Configurações da empresa activa, guardadas no servidor. */
export function useCompanySettings() {
  const { data: saved, status, error } = store.useStore();
  // Preenche campos novos com os valores por omissão (registos gravados antes de existirem).
  const company: CompanySettings = saved
    ? { ...EMPTY_COMPANY, ...saved, documents: { ...EMPTY_COMPANY.documents, ...saved.documents } }
    : EMPTY_COMPANY;
  const save = useCallback(async (next: CompanySettings) => {
    const result = await saveCompany(next);
    if (result.ok) store.update(() => next);
    return result;
  }, []);
  return { company, isConfigured: Boolean(saved?.name), save, loaded: status === "ready", loadError: status === "error" ? error : undefined };
}
