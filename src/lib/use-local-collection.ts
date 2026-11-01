"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * Colecção guardada NESTE navegador (localStorage) até existir base de dados
 * (Fase 3). Não é partilhada entre dispositivos. Sincroniza entre separadores.
 */
export function createLocalCollection<T extends { id: string }>(key: string, isValid: (v: unknown) => v is T) {
  const event = `${key}:change`;

  function read(): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function subscribe(cb: () => void) {
    window.addEventListener("storage", cb);
    window.addEventListener(event, cb);
    return () => {
      window.removeEventListener("storage", cb);
      window.removeEventListener(event, cb);
    };
  }

  function parse(raw: string | null): T[] {
    if (!raw) return [];
    try {
      const v = JSON.parse(raw) as unknown;
      return Array.isArray(v) ? v.filter(isValid) : [];
    } catch {
      return [];
    }
  }

  return function useLocalCollection() {
    const raw = useSyncExternalStore(subscribe, read, () => null);
    const records = useMemo(() => parse(raw), [raw]);

    const write = useCallback((next: T[]): boolean => {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
        window.dispatchEvent(new Event(event));
        return true;
      } catch {
        return false;
      }
    }, []);

    const upsert = useCallback((record: T) => write([...parse(read()).filter((r) => r.id !== record.id), record]), [write]);
    const remove = useCallback((id: string) => write(parse(read()).filter((r) => r.id !== id)), [write]);

    return { records, upsert, remove };
  };
}
