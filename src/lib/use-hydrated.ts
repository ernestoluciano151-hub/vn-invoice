"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** false na renderização do servidor e na hidratação; true depois, já com o armazenamento do navegador disponível. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noop, () => true, () => false);
}
