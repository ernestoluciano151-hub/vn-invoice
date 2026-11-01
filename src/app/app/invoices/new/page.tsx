import type { Metadata } from "next";
import { connection } from "next/server";
import { InvoiceEditor } from "@/components/invoicing/invoice-editor";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";
import type { DocumentTypeCode } from "@/modules/invoicing/config/document-types";
import { currentAgtEnvironment } from "../server-context";

export const metadata: Metadata = { title: "Novo documento" };

/** ?tipo= na barra de endereço (ex.: /app/invoices/new?tipo=proforma). */
const TYPE_PARAM: Record<string, DocumentTypeCode> = {
  proforma: "proforma",
  factura: "invoice",
  "factura-recibo": "invoice_receipt",
};

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ tipo?: string | string[] }> }) {
  // Página dinâmica: a data de hoje (fuso de Luanda) é calculada no servidor a cada pedido.
  await connection();
  const { tipo } = await searchParams;
  const initialType = (typeof tipo === "string" && TYPE_PARAM[tipo]) || "invoice";
  return <InvoiceEditor today={todayInLuanda()} agtEnvironment={currentAgtEnvironment()} initialType={initialType} />;
}
