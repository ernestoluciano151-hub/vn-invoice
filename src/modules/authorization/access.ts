import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";
import { ROLE_PERMISSIONS, STATEMENTS } from "./domain/permissions.ts";

/**
 * Controlo de acessos do plugin `organization`, construído a partir da matriz do domínio.
 * As permissões próprias do Better Auth (organização, membros, convites) seguem os papéis base:
 * owner como `ownerAc`, admin como `adminAc`, operator e accountant como `memberAc`.
 * Ninguém apaga a empresa: além de faltar no admin, a eliminação está desligada no plugin (auth.ts).
 * Usado no servidor e no cliente.
 */
export const ac = createAccessControl({ ...defaultStatements, ...STATEMENTS });

export const roles = {
  owner: ac.newRole({ ...ownerAc.statements, ...ROLE_PERMISSIONS.owner } as never),
  admin: ac.newRole({ ...adminAc.statements, ...ROLE_PERMISSIONS.admin } as never),
  operator: ac.newRole({ ...memberAc.statements, ...ROLE_PERMISSIONS.operator } as never),
  accountant: ac.newRole({ ...memberAc.statements, ...ROLE_PERMISSIONS.accountant } as never),
};
