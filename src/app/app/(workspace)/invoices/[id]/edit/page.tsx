import type { Metadata } from "next";
import { DataReady } from "@/components/layout/data-ready";
import { connection } from "next/server";
import { InvoiceEditor } from "@/components/invoicing/invoice-editor";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";
import { currentAgtEnvironment, fiscalIssueOpen } from "../../server-context";

export const metadata: Metadata = { title: "Editar rascunho" };

export default async function EditDraftPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return <DataReady><InvoiceEditor key={id} today={todayInLuanda()} agtEnvironment={currentAgtEnvironment()} fiscalIssue={await fiscalIssueOpen()} documentId={id} /></DataReady>;
}
