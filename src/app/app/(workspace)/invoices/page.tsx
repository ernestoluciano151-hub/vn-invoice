import type { Metadata } from "next";
import { DataReady } from "@/components/layout/data-ready";
import { connection } from "next/server";
import { DocumentsManager } from "@/components/documents/documents-manager";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Documentos" };

export default async function DocumentsPage() {
  await connection();
  return <DataReady><DocumentsManager today={todayInLuanda()} /></DataReady>;
}
