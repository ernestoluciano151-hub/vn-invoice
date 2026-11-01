"use client";

import { createLocalCollection } from "@/lib/use-local-collection";
import type { Customer } from "@/modules/customers/types";

const useCustomers = createLocalCollection<Customer>(
  "vn-invoice:customers:v1",
  (v): v is Customer => typeof v === "object" && v !== null && typeof (v as Customer).id === "string" && typeof (v as Customer).name === "string",
);

/** Clientes guardados neste navegador até à base de dados (Fase 3). */
export function useCustomerBook() {
  const { records, upsert, remove } = useCustomers();
  return { customers: records, upsert, remove };
}
