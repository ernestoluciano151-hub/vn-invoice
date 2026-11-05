/**
 * Papéis e permissões da empresa (docs/authorization.md §3). Negação por omissão:
 * o que não está aqui não é permitido. As permissões da plataforma são outra guarda (doc. 03).
 */
export const TENANT_ROLES = ["owner", "admin", "operator", "accountant"] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

/** Papéis que um convite pode dar: o proprietário é único e não se convida. */
export const INVITABLE_ROLES = ["admin", "operator", "accountant"] as const satisfies readonly TenantRole[];

export function isInvitableRole(value: unknown): value is (typeof INVITABLE_ROLES)[number] {
  return typeof value === "string" && (INVITABLE_ROLES as readonly string[]).includes(value);
}

/** Nomes dos papéis na interface (docs/authorization.md §2). */
export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  operator: "Operador",
  accountant: "Contabilista",
};

/** O que cada papel pode fazer, em poucas palavras, para quem convida (resume ROLE_PERMISSIONS). */
export const TENANT_ROLE_DESCRIPTIONS: Record<TenantRole, string> = {
  owner: "Quem criou a empresa. Tem todos os acessos e é o único que trata do plano, do pagamento e da eliminação da conta.",
  admin: "Faz tudo na empresa, incluindo gerir a equipa e as configurações, menos mudar o plano ou pagar.",
  operator: "Cria e emite facturas, regista pagamentos e trata dos clientes e dos artigos.",
  accountant: "Consulta, envia e descarrega os documentos e exporta os relatórios. Não cria nem altera nada.",
};

export const STATEMENTS = {
  tenant: ["view", "update", "transfer_ownership"],
  user: ["view", "invite", "update_role", "disable"],
  subscription: ["view", "change_plan", "pay", "close_account"],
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

/** Resposta quando o papel não permite a operação (acções do servidor). */
export const NOT_ALLOWED = "O seu papel nesta empresa não permite esta operação.";

export function isTenantRole(value: unknown): value is TenantRole {
  return typeof value === "string" && (TENANT_ROLES as readonly string[]).includes(value);
}

export function can<R extends Resource>(role: TenantRole, resource: R, action: Action<R>): boolean {
  const allowed = ROLE_PERMISSIONS[role][resource] as readonly string[] | undefined;
  return allowed?.includes(action) ?? false;
}
