import type { Metadata } from "next";
import { PlansOverview } from "@/components/subscription/plans-overview";
import { DRAFT_PLAN_CATALOG } from "@/modules/plans/config/draft-catalog";

export const metadata: Metadata = { title: "Subscrição" };

export default function Page() {
  return <PlansOverview catalog={DRAFT_PLAN_CATALOG} />;
}
