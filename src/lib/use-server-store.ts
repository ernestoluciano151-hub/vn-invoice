"use client";

import { useSyncExternalStore } from "react";
import type { ActionResult } from "@/lib/server/tenant-action";

/**
 * Cópia no browser de dados da empresa activa que vivem no servidor (Fase 3). Carrega na primeira
 * utilização e é actualizada depois de cada gravação aceite pelo servidor. Quando a sessão ou a empresa
 * mudam, `setDataScope` esvazia todas as cópias, para nunca mostrar dados de outra empresa.
 */
export type StoreState<S> = { data: S; status: "idle" | "loading" | "ready" | "error"; error?: string };

type Store = { reset: () => void };
const stores = new Set<Store>();
let scope: string | null = null;

export function setDataScope(key: string) {
  if (scope === key) return;
  scope = key;
  for (const store of stores) store.reset();
}

export function createServerStore<S>(load: () => Promise<ActionResult<S>>, empty: S) {
  const initial: StoreState<S> = { data: empty, status: "idle" };
  let state = initial;
  let generation = 0;
  const listeners = new Set<() => void>();

  function set(next: StoreState<S>) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function refresh() {
    const current = ++generation;
    if (state.status !== "ready") set({ ...state, status: "loading" });
    let result: ActionResult<S>;
    try {
      result = await load();
    } catch {
      result = { ok: false, error: "Não foi possível carregar os dados. Verifique a ligação e recarregue a página." };
    }
    // Uma mudança de empresa a meio do pedido invalida a resposta.
    if (current !== generation) return;
    set(result.ok ? { data: result.value, status: "ready" } : { ...state, status: "error", error: result.error });
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    if (state.status === "idle") void refresh();
    return () => listeners.delete(listener);
  }

  stores.add({
    reset() {
      // Chamado durante a renderização (DataScope): a cópia esvazia já, e quem estiver a ouvir só é
      // avisado depois, fora da renderização.
      generation += 1;
      state = initial;
      queueMicrotask(() => {
        for (const listener of listeners) listener();
        if (listeners.size && state.status === "idle") void refresh();
      });
    },
  });

  return {
    useStore: () => useSyncExternalStore(subscribe, () => state, () => initial),
    refresh,
    update(fn: (data: S) => S) {
      set({ ...state, data: fn(state.data) });
    },
  };
}
