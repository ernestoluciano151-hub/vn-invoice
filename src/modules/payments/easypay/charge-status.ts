import type { ProviderChargeState } from "../domain/provider.ts";

/** Estados de uma cobrança na AppyPay v2.0 [DOC]: Requested, Pending, Success, Failed. */
export function toProviderChargeState(status: unknown): ProviderChargeState {
  switch (status) {
    case "Requested":
    case "Pending":
      return "pending";
    case "Success":
      return "paid";
    case "Failed":
      return "failed";
    default:
      // Estado não documentado: não activa, vai para revisão.
      return "unknown";
  }
}
