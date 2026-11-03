"use client";

import { useCallback } from "react";
import { loadCustomers, removeCustomer, saveCustomer } from "@/app/app/data-actions";
import { createServerStore } from "@/lib/use-server-store";
import type { Customer } from "@/modules/customers/types";

const store = createServerStore<Customer[]>(loadCustomers, []);

/** Clientes da empresa activa, guardados no servidor. */
export function useCustomerBook() {
  const { data: customers, status, error } = store.useStore();
  const upsert = useCallback(async (customer: Customer) => {
    const result = await saveCustomer(customer);
    if (result.ok) store.update((all) => [...all.filter((c) => c.id !== customer.id), customer]);
    return result;
  }, []);
  const remove = useCallback(async (id: string) => {
    const result = await removeCustomer(id);
    if (result.ok) store.update((all) => all.filter((c) => c.id !== id));
    return result;
  }, []);
  return { customers, upsert, remove, loaded: status === "ready", loadError: status === "error" ? error : undefined };
}
