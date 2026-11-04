import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PausedAccount } from "@/components/subscription/paused-account";
import { prisma } from "@/lib/server/prisma";
import { requestEntitlements } from "@/lib/server/subscriptions";
import { can } from "@/modules/authorization/domain/permissions";
import { isCompanySettings } from "@/modules/company/domain/company-form";
import { requireTenantContext } from "@/modules/identity/session";
import { TRIAL_PLAN_CODE } from "@/modules/plans/config/trial";
import { graceEndsAt } from "@/modules/subscriptions/domain/status";
import { pendingOrder } from "@/modules/subscriptions/orders-store";

export const metadata: Metadata = { title: "Conta pausada" };

/**
 * O que a conta pausada mostra no lugar de qualquer serviço da empresa (D-20): os dados da conta e da
 * empresa, desde quando está pausada e o caminho para pagar, a única forma de regularizar. Tudo lido no
 * servidor; a empresa vem da sessão.
 */
export default async function Page() {
  const context = await requireTenantContext();
  const entitlements = await requestEntitlements(context.tenantId);
  if (entitlements.access.operate) redirect("/app/dashboard");

  const [profile, subscription, owner, pending, trialPlan] = await Promise.all([
    prisma.companyProfile.findUnique({ where: { tenantId: context.tenantId }, select: { data: true } }),
    prisma.subscription.findUnique({
      where: { tenantId: context.tenantId },
      select: { currentContract: { select: { planVersion: { select: { plan: { select: { name: true } } } } } } },
    }),
    prisma.member.findFirst({ where: { organizationId: context.tenantId, role: "owner" }, select: { user: { select: { name: true } } } }),
    pendingOrder(prisma, context.tenantId),
    prisma.plan.findUnique({ where: { code: TRIAL_PLAN_CODE }, select: { name: true } }),
  ]);
  const company = profile && isCompanySettings(profile.data) ? profile.data : null;
  const planName = subscription?.currentContract?.planVersion.plan.name ?? null;
  const pausedAt = entitlements.periodEndsAt ? graceEndsAt(entitlements.periodEndsAt) : entitlements.trialEndsAt;

  return (
    <PausedAccount
      view={{
        suspended: entitlements.status === "suspended",
        trialEnded: entitlements.status !== "suspended" && !planName,
        companyName: company?.name || context.tenantName,
        taxId: company?.taxId || null,
        phone: company?.phone || null,
        email: company?.email || null,
        plan: planName ? `Plano ${planName}` : `Período de experiência (limites do ${trialPlan?.name ?? TRIAL_PLAN_CODE})`,
        pausedAt: pausedAt.toISOString(),
        userName: context.userName,
        userEmail: context.userEmail,
        canPay: can(context.role, "subscription", "pay"),
        ownerName: owner?.user.name ?? null,
        pendingOrder: pending ? { planName: pending.planName, amountDue: pending.amountDue, expiresAt: pending.expiresAt } : null,
        supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
      }}
    />
  );
}
