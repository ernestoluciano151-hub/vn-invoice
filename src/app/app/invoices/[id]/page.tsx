import type { Metadata } from "next";
import { connection } from "next/server";
import { DocumentDetail } from "@/components/documents/document-detail";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Documento" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return <DocumentDetail key={id} id={id} today={todayInLuanda()} />;
}
