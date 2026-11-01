import type { Metadata } from "next";
import { connection } from "next/server";
import { InvoiceEditor } from "@/components/invoicing/invoice-editor";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";
import { loadAgtConfig, type AgtEnvironment } from "@/modules/agt/config/environments";

export const metadata: Metadata = { title: "Emitir factura" };

export default async function NewInvoicePage() {
  // Página dinâmica: a data de hoje (fuso de Luanda) é calculada no servidor a cada pedido.
  await connection();
  const today = todayInLuanda();
  // Estado real da integração — o cliente só recebe o nome do ambiente, nunca a configuração.
  let agtEnvironment: AgtEnvironment = "disabled";
  try {
    agtEnvironment = loadAgtConfig(process.env).environment;
  } catch (e) {
    // Configuração inválida: a integração fica desligada e o erro vai para os logs do servidor (sem segredos).
    console.error("[agt] configuração inválida:", (e as Error).message);
  }
  return <InvoiceEditor today={today} agtEnvironment={agtEnvironment} />;
}
