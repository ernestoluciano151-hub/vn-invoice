"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Quem está na sessão e em que empresa, resolvido no servidor pelo layout da área de cliente. */
export type Account = {
  userName: string;
  userEmail: string;
  tenantName: string;
  roleLabel: string;
};

const AccountContext = createContext<Account | null>(null);

export function AccountProvider({ account, children }: { account: Account; children: ReactNode }) {
  return <AccountContext.Provider value={account}>{children}</AccountContext.Provider>;
}

export function useAccount(): Account {
  const account = useContext(AccountContext);
  if (!account) throw new Error("useAccount só funciona dentro do AccountProvider.");
  return account;
}
