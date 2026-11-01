/**
 * Papéis e permissões da empresa (docs/authorization.md §3). Negação por omissão:
 * o que não está aqui não é permitido. As permissões da plataforma são outra guarda (doc. 03).
 */
export const TENANT_ROLES = ["owner", "admin", "operator", "accountant"] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

/** Nomes dos papéis na interface (docs/authorization.md §2). */
export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  operator: "Operador",
  accountant: "Contabilista",
};

export const STATEMENTS = {
  tenant: ["view", "update", "transfer_ownership"],
  user: ["view", "invite", "update_role", "disable"],
  subscription: ["view", "change_plan", "pay"],
  customer: ["view", "create", "update", "delete"],
  product: ["view", "create", "update", "delete"],
  invoice: ["view", "create", "issue", "cancel", "credit_note", "send", "download"],
  payment: ["view", "register", "delete"],
  report: ["view", "export"],
  settings: ["view", "update"],
  audit: ["view"],
} as const;

export type Resource = keyof typeof STATEMENTS;
export type Action<R extends Resource> = (typeof STATEMENTS)[R][number];
export type RolePermissions = { [R in Resource]?: readonly Action<R>[] };

export const ROLE_PERMISSIONS: Record<TenantRole, RolePermissions> = {
  owner: STATEMENTS,
  admin: {
    tenant: ["view", "update"],
    user: ["view", "invite", "update_role", "disable"],
    subscription: ["view"],
    customer: ["view", "create", "update", "delete"],
    product: ["view", "create", "update", "delete"],
    invoice: ["view", "create", "issue", "cancel", "credit_note", "send", "download"],
    payment: ["view", "register", "delete"],
    report: ["view", "export"],
    settings: ["view", "update"],
  },
  operator: {
    tenant: ["view"],
    customer: ["view", "create", "update"],
    product: ["view", "create", "update"],
    invoice: ["view", "create", "issue", "send", "download"],
    payment: ["view", "register"],
  },
  accountant: {
    tenant: ["view"],
    subscription: ["view"],
    customer: ["view"],
    product: ["view"],
    invoice: ["view", "send", "download"],
    payment: ["view"],
    report: ["view", "export"],
  },
};

export function isTenantRole(value: unknown): value is TenantRole {
  return typeof value === "string" && (TENANT_ROLES as readonly string[]).includes(value);
}

export function can<R extends Resource>(role: TenantRole, resource: R, action: Action<R>): boolean {
  const allowed = ROLE_PERMISSIONS[role][resource] as readonly string[] | undefined;
  return allowed?.includes(action) ?? false;
}
