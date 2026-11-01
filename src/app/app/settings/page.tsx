import type { Metadata } from "next";
import { connection } from "next/server";
import { SettingsManager } from "@/components/settings/settings-manager";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Configurações" };

export default async function SettingsPage() {
  // A data determina as taxas em vigor oferecidas como predefinidas.
  await connection();
  return <SettingsManager today={todayInLuanda()} />;
}
