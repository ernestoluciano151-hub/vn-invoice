import type { Metadata } from "next";
import { DataReady } from "@/components/layout/data-ready";
import { CustomersManager } from "@/components/customers/customers-manager";

export const metadata: Metadata = { title: "Clientes" };

export default function CustomersPage() {
  return <DataReady><CustomersManager /></DataReady>;
}
