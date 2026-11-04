// Matriz de permissões da empresa: tem de coincidir com docs/authorization.md §3.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROLE_PERMISSIONS,
  STATEMENTS,
  TENANT_ROLES,
  can,
  isInvitableRole,
  isTenantRole,
} from "../../src/modules/authorization/domain/permissions.ts";

// Linha a linha da tabela do documento: [recurso.acção, owner, admin, operator, accountant]
const MATRIX: [string, boolean, boolean, boolean, boolean][] = [
  ["tenant.view", true, true, true, true],
  ["tenant.update", true, true, false, false],
  ["tenant.transfer_ownership", true, false, false, false],
  ["user.view", true, true, false, false],
  ["user.invite", true, true, false, false],
  ["user.update_role", true, true, false, false],
  ["user.disable", true, true, false, false],
  ["subscription.view", true, true, false, true],
  ["subscription.change_plan", true, false, false, false],
  ["subscription.pay", true, false, false, false],
  ["subscription.close_account", true, false, false, false],
  ["customer.view", true, true, true, true],
  ["customer.create", true, true, true, false],
  ["customer.update", true, true, true, false],
  ["customer.delete", true, true, false, false],
  ["product.view", true, true, true, true],
  ["product.create", true, true, true, false],
  ["product.update", true, true, true, false],
  ["product.delete", true, true, false, false],
  ["invoice.view", true, true, true, true],
  ["invoice.create", true, true, true, false],
  ["invoice.issue", true, true, true, false],
  ["invoice.cancel", true, true, false, false],
  ["invoice.credit_note", true, true, false, false],
  ["invoice.send", true, true, true, true],
  ["invoice.download", true, true, true, true],
  ["payment.view", true, true, true, true],
  ["payment.register", true, true, true, false],
  ["payment.delete", true, true, false, false],
  ["report.view", true, true, false, true],
  ["report.export", true, true, false, true],
  ["settings.view", true, true, false, false],
  ["settings.update", true, true, false, false],
  ["audit.view", true, false, false, false],
];

test("a matriz cobre todas as permissões declaradas", () => {
  const declared = Object.entries(STATEMENTS).flatMap(([r, actions]) => actions.map((a) => `${r}.${a}`)).sort();
  assert.deepEqual(MATRIX.map(([p]) => p).sort(), declared);
});

test("cada papel tem exactamente as permissões do documento", () => {
  for (const [permission, ...expected] of MATRIX) {
    const [resource, action] = permission.split(".");
    TENANT_ROLES.forEach((role, i) => {
      assert.equal(can(role, resource as never, action as never), expected[i], `${role} ${permission}`);
    });
  }
});

test("papéis desconhecidos não são aceites", () => {
  assert.equal(isTenantRole("owner"), true);
  assert.equal(isTenantRole("PLATFORM_ADMIN"), false);
  assert.equal(isTenantRole(undefined), false);
  assert.deepEqual(Object.keys(ROLE_PERMISSIONS).sort(), [...TENANT_ROLES].sort());
});

test("um convite nunca dá o papel de proprietário nem o «member» genérico", () => {
  assert.equal(isInvitableRole("admin"), true);
  assert.equal(isInvitableRole("operator"), true);
  assert.equal(isInvitableRole("accountant"), true);
  assert.equal(isInvitableRole("owner"), false);
  assert.equal(isInvitableRole("member"), false);
});
