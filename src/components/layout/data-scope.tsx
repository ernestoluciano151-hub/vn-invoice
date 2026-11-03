"use client";

import { setDataScope } from "@/lib/use-server-store";

/** Liga as cópias dos dados à sessão e à empresa activa (ver use-server-store). Corre antes dos filhos. */
export function DataScope({ scopeKey, children }: { scopeKey: string; children: React.ReactNode }) {
  setDataScope(scopeKey);
  return children;
}
