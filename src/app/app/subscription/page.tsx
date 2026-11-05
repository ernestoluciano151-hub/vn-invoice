import type { Metadata } from "next";
import { PlansOverview } from "@/components/subscription/plans-overview";
import { SubscriptionSummary } from "@/components/subscription/subscription-summary";
import { paymentChannels } from "@/lib/server/payments";
import { prisma } from "@/lib/server/prisma";
import { entitlementsFor } from "@/lib/server/subscriptions";
import { requireTenantContext } from "@/modules/identity/session";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";
import { can } from "@/modules/authorization/domain/permissions";
import { loadCatalog, loadPlans } from "@/modules/plans/catalog-store";
import type { Duration, PlanCode } from "@/modules/plans/domain/catalog";
import { TRIAL_PLAN_CODE } from "@/modules/plans/config/trial";
import { quotaMonth } from "@/modules/subscriptions/domain/quota";
import { pendingAttempt } from "@/modules/payments/store";
import { pendingOrder } from "@/modules/subscriptions/orders-store";
import { documentsIssuedIn } from "@/modules/subscriptions/store";
import { seatsUsed } from "@/modules/tenancy/domain/seats";
import { seatUsage } from "@/modules/tenancy/seats";

export const metadata: Metadata = { title: "Subscrição" };

export default async function Page() {
  // Empresa da sessão, lida no servidor; nada vem do pedido.
  const { tenantId, role } = await requireTenantContext();
  const [catalog, forSale, entitlements, documents, seats, subscription, pending] = await Promise.all([
    loadCatalog(prisma, tenantId),
    loadPlans(prisma, tenantId, { forSale: true }),
    entitlementsFor(tenantId),
    documentsIssuedIn(prisma, tenantId, quotaMonth(todayInLuanda())),
    seatUsage(prisma, tenantId),
    prisma.subscription.findUnique({
      where: { tenantId },
      select: { currentContract: { select: { duration: true, planVersion: { select: { planCode: true, plan: { select: { name: true } } } } } } },
    }),
    pendingOrder(prisma, tenantId),
  ]);
  const contract = subscription?.currentContract;
  const attempt = pending ? await pendingAttempt(prisma, tenantId, pending.id) : null;
  const hasPeriod = entitlements.status === "active" || entitlements.status === "cancelled" || entitlements.status === "past_due";
  const trialPlanName = catalog.plans.find((p) => p.code === TRIAL_PLAN_CODE)?.name ?? TRIAL_PLAN_CODE;
  return (
    <PlansOverview
      catalog={catalog}
      ordering={{
        canOrder: can(role, "subscription", "change_plan"),
        forSale: forSale.filter((p) => p.code !== "ENTERPRISE" && Object.keys(p.prices).length > 0).map((p) => p.code),
        pending,
        current: contract && hasPeriod ? { code: contract.planVersion.planCode as PlanCode, duration: contract.duration as Duration } : null,
        payment: { reference: paymentChannels().reference, attempt },
      }}
      summary={
        <SubscriptionSummary
          view={{
            status: entitlements.status,
            planName: contract?.planVersion.plan.name ?? null,
            trialPlanName,
            endsAt: (entitlements.periodEndsAt ?? entitlements.trialEndsAt).toISOString(),
            documents: { used: documents, limit: entitlements.limits.documentsPerMonth },
            users: { used: seatsUsed(seats), limit: seats.limit },
          }}
        />
      }
    />
  );
}
