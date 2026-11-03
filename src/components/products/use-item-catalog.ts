"use client";

import { useCallback } from "react";
import { loadItems, removeItem, saveItem } from "@/app/app/data-actions";
import { createServerStore } from "@/lib/use-server-store";
import type { CatalogItem } from "@/modules/products/types";

const store = createServerStore<CatalogItem[]>(loadItems, []);

/** Catálogo de artigos e serviços da empresa activa, guardado no servidor. */
export function useItemCatalog() {
  const { data: items, status, error } = store.useStore();
  const upsert = useCallback(async (item: CatalogItem) => {
    const result = await saveItem(item);
    if (result.ok) store.update((all) => [...all.filter((i) => i.id !== item.id), item]);
    return result;
  }, []);
  const remove = useCallback(async (id: string) => {
    const result = await removeItem(id);
    if (result.ok) store.update((all) => all.filter((i) => i.id !== id));
    return result;
  }, []);
  return { items, upsert, remove, loaded: status === "ready", loadError: status === "error" ? error : undefined };
}
