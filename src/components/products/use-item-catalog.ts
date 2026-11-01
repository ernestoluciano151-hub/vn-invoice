"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { CatalogItem } from "@/modules/products/types";

/**
 * Catálogo de itens guardado NESTE navegador (localStorage) até existir base de
 * dados (Fase 3). Não é partilhado entre dispositivos.
 */
const KEY = "vn-invoice:items:v1";
const EVENT = "vn-invoice:items-change";

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

function parse(raw: string | null): CatalogItem[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as CatalogItem[]).filter((i) => i && typeof i.id === "string" && typeof i.code === "string") : [];
  } catch {
    return [];
  }
}

export function useItemCatalog() {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const items = useMemo(() => parse(raw), [raw]);

  const write = useCallback((next: CatalogItem[]): boolean => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(EVENT));
      return true;
    } catch {
      return false;
    }
  }, []);

  const upsert = useCallback(
    (item: CatalogItem) => write([...parse(read()).filter((i) => i.id !== item.id), item]),
    [write],
  );
  const remove = useCallback((id: string) => write(parse(read()).filter((i) => i.id !== id)), [write]);

  return { items, upsert, remove };
}
