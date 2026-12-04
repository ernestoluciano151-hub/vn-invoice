import type { ProviderChargeState } from "../domain/provider.ts";

/**
 * Estados de uma cobrança na AppyPay v2.0 [DOC]: Requested, Pending, Success, Failed. `Expired` (código 245) é o
 * desfecho de uma referência que passou o prazo sem ser paga (resposta da AppyPay por email, 03/12/2026).
 */
export function toProviderChargeState(status: unknown): ProviderChargeState {
  switch (status) {
    case "Requested":
    case "Pending":
      return "pending";
    case "Success":
      return "paid";
    case "Failed":
      return "failed";
    case "Expired":
      return "expired";
    default:
      // Estado não documentado: não activa, vai para revisão.
      return "unknown";
  }
}
