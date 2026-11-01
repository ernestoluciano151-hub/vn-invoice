"use client";

import { createLocalCollection } from "@/lib/use-local-collection";
import type { CatalogItem } from "@/modules/products/types";

const useItems = createLocalCollection<CatalogItem>(
  "vn-invoice:items:v1",
  (v): v is CatalogItem => typeof v === "object" && v !== null && typeof (v as CatalogItem).id === "string" && typeof (v as CatalogItem).code === "string",
);

/** Catálogo de itens guardado neste navegador até à base de dados (Fase 3). */
export function useItemCatalog() {
  const { records, upsert, remove } = useItems();
  return { items: records, upsert, remove };
}
