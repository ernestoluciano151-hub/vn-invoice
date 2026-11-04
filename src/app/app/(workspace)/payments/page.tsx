import type { Metadata } from "next";
import { DataReady } from "@/components/layout/data-ready";
import { connection } from "next/server";
import { PaymentsOverview } from "@/components/payments/payments-overview";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Pagamentos" };

export default async function Page() {
  await connection();
  return <DataReady><PaymentsOverview today={todayInLuanda()} /></DataReady>;
}
