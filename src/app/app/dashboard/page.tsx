import type { Metadata } from "next";
import { connection } from "next/server";
import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Page() {
  // A data de hoje (fuso de Luanda) é calculada a cada pedido.
  await connection();
  return <DashboardOverview today={todayInLuanda()} />;
}
