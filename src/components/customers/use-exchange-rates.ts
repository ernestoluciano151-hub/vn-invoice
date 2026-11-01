"use client";

import { useEffect, useState } from "react";
import type { RateLookup } from "@/modules/exchange-rates/bna/client";

type State = { status: "loading" } | { status: "ready"; rates: RateLookup[] } | { status: "error" };

/** Taxas de referência de venda do BNA, obtidas pelo servidor (/api/exchange-rates). */
export function useExchangeRates(enabled: boolean): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    fetch("/api/exchange-rates", { signal: ctrl.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body: { rates: RateLookup[] }) => setState({ status: "ready", rates: body.rates }))
      .catch((e: unknown) => {
        if (!(e instanceof Error && e.name === "AbortError")) setState({ status: "error" });
      });
    return () => ctrl.abort();
  }, [enabled]);
  return state;
}
