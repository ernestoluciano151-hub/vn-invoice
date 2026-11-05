// Subscrição aberta para os testes que gravam documentos sem passar pela quota (os da quota usam a real).
import { resolveEntitlements, type Entitlements } from "../../src/modules/subscriptions/domain/entitlements.ts";

export function openEntitlements(documentsPerMonth = 100_000): Entitlements {
  const now = new Date();
  return resolveEntitlements({
    subscription: { status: "trialing", trialEndsAt: new Date(now.getTime() + 30 * 86_400_000), periodEndsAt: null },
    contractLimits: null,
    trialLimits: { users: 4, documentsPerMonth },
    now,
  });
}
