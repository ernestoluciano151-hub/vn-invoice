import type { Metadata } from "next";
import { DataReady } from "@/components/layout/data-ready";
import { connection } from "next/server";
import { InvoiceEditor } from "@/components/invoicing/invoice-editor";
import { ReceiptEditor } from "@/components/payments/receipt-editor";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";
import type { DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import { currentAgtEnvironment, fiscalIssueOpen } from "../server-context";

export const metadata: Metadata = { title: "Novo documento" };

/** ?tipo= na barra de endereço (ex.: /app/invoices/new?tipo=proforma). */
const TYPE_PARAM: Record<string, DocumentTypeCode> = {
  proforma: "proforma",
  factura: "invoice",
  "factura-recibo": "invoice_receipt",
  adiantamento: "advance_invoice",
  global: "global_invoice",
};

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string | string[]; documento?: string | string[] }>;
}) {
  // Página dinâmica: a data de hoje (fuso de Luanda) é calculada no servidor a cada pedido.
  await connection();
  const { tipo, documento } = await searchParams;
  // O recibo tem formulário próprio (?tipo=recibo&documento=<id da factura>).
  if (tipo === "recibo") return <DataReady><ReceiptEditor today={todayInLuanda()} forDocumentId={typeof documento === "string" ? documento : undefined} /></DataReady>;
  const initialType = (typeof tipo === "string" && TYPE_PARAM[tipo]) || "invoice";
  return <DataReady><InvoiceEditor today={todayInLuanda()} agtEnvironment={currentAgtEnvironment()} fiscalIssue={await fiscalIssueOpen()} initialType={initialType} /></DataReady>;
}
