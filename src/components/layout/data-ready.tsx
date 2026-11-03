"use client";

import type { ReactNode } from "react";
import { GlassButton } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { useCustomerBook } from "@/components/customers/use-customer-book";
import { useDocuments } from "@/components/documents/use-documents";
import { useItemCatalog } from "@/components/products/use-item-catalog";
import { useCompanySettings } from "@/components/settings/use-company-settings";

/** Mostra o conteúdo só depois de os dados da empresa chegarem do servidor (nunca listas vazias por engano). */
export function DataReady({ children, label = "A carregar os dados da empresa…" }: { children: ReactNode; label?: string }) {
  const stores = [useCompanySettings(), useCustomerBook(), useItemCatalog(), useDocuments()];
  const loadError = stores.find((s) => s.loadError)?.loadError;
  if (loadError) {
    return (
      <ErrorState
        title="Não foi possível carregar os dados"
        description={loadError}
        action={<GlassButton onClick={() => window.location.reload()}>Tentar de novo</GlassButton>}
      />
    );
  }
  if (!stores.every((s) => s.loaded)) return <LoadingState label={label} />;
  return children;
}
