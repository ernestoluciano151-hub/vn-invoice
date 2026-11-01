"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { InvoiceDraft } from "@/modules/invoicing/domain/draft";

/**
 * Rascunho guardado NESTE navegador (localStorage) até existir persistência no
 * servidor (Fase 3). Não é partilhado entre dispositivos e pode ser perdido.
 */
const KEY = "vn-invoice:draft:v1";
const EVENT = "vn-invoice:draft-change";

export type StoredDraft = { savedAt: string; draft: InvoiceDraft };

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

export function parseStoredDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as StoredDraft;
    return v && typeof v.savedAt === "string" && v.draft && Array.isArray(v.draft.lines) ? v : null;
  } catch {
    return null;
  }
}

export function useLocalDraft() {
  const raw = useSyncExternalStore(subscribe, read, () => null);

  const save = useCallback((draft: InvoiceDraft): string | null => {
    try {
      const value: StoredDraft = { savedAt: new Date().toISOString(), draft };
      window.localStorage.setItem(KEY, JSON.stringify(value));
      window.dispatchEvent(new Event(EVENT));
      return value.savedAt;
    } catch {
      return null;
    }
  }, []);

  const clear = useCallback(() => {
    try {
      window.localStorage.removeItem(KEY);
      window.dispatchEvent(new Event(EVENT));
    } catch {
      /* armazenamento indisponível */
    }
  }, []);

  return { stored: parseStoredDraft(raw), save, clear };
}
