import type { Metadata } from "next";
import { DataReady } from "@/components/layout/data-ready";
import { connection } from "next/server";
import { ProductsManager } from "@/components/products/products-manager";
import { todayInLuanda } from "@/modules/invoicing/config/commercial-terms";

export const metadata: Metadata = { title: "Produtos e serviços" };

export default async function ProductsPage() {
  // A data determina as regras fiscais em vigor (vigência) — calculada no servidor.
  await connection();
  return <DataReady><ProductsManager today={todayInLuanda()} /></DataReady>;
}
