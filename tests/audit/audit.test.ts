// Auditoria: metadados sem segredos, IP em hash e o evento certo para cada pedido de autenticação.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hashIdentifier, hashIp, sanitizeMetadata } from "../../src/modules/audit/domain/audit-entry.ts";
import { describeAuthEvent } from "../../src/modules/identity/domain/auth-audit.ts";

test("os metadados perdem senhas, tokens e códigos, também dentro de objectos", () => {
  const clean = sanitizeMetadata({
    role: "operator",
    password: "x",
    nested: { token: "t", backupCodes: ["a"], name: "Ana" },
    note: "a".repeat(300),
  }) as Record<string, unknown>;
  assert.equal(clean.role, "operator");
  assert.equal(clean.password, "[removido]");
  assert.deepEqual(clean.nested, { token: "[removido]", backupCodes: "[removido]", name: "Ana" });
  assert.equal((clean.note as string).length, 201);
});

test("o IP fica em hash com chave: igual para o mesmo IP, diferente com outra chave, nulo sem IP", () => {
  const a = hashIp("102.218.1.10", "k1");
  assert.equal(a, hashIp("102.218.1.10", "k1"));
  assert.notEqual(a, hashIp("102.218.1.10", "k2"));
  assert.equal(a!.includes("102"), false);
  assert.equal(hashIp(null, "k1"), null);
  assert.equal(hashIdentifier(" Ana@Empresa.AO ", "k"), hashIdentifier("ana@empresa.ao", "k"));
});

test("login: certo, falhado e com segundo passo", () => {
  assert.deepEqual(describeAuthEvent({ path: "/sign-in/email", ok: true, returned: {}, newSessionUserId: "u1", newSessionTenantId: "t1" }), {
    action: "auth.sign_in",
    actorId: "u1",
    tenantId: "t1",
    metadata: { method: "password" },
  });
  const failed = describeAuthEvent({ path: "/sign-in/email", ok: false, errorCode: "INVALID_EMAIL_OR_PASSWORD", emailHash: "h" });
  assert.equal(failed?.action, "auth.sign_in_failed");
  assert.equal(failed?.targetId, "h");
  assert.equal(
    describeAuthEvent({ path: "/sign-in/email", ok: true, returned: { twoFactorRedirect: true }, emailHash: "h" })?.action,
    "auth.sign_in_two_factor_required",
  );
});

test("o código do 2FA só conta como login quando vem do segundo passo", () => {
  const signIn = describeAuthEvent({ path: "/two-factor/verify-totp", ok: true, inTwoFactorSignIn: true, newSessionUserId: "u1" });
  assert.equal(signIn?.action, "auth.sign_in");
  assert.deepEqual(signIn?.metadata, { method: "password+totp" });
  assert.equal(describeAuthEvent({ path: "/two-factor/verify-totp", ok: false, inTwoFactorSignIn: true })?.action, "auth.two_factor_failed");
  // A confirmação durante a activação é registada pelo hook do utilizador, não aqui.
  assert.equal(describeAuthEvent({ path: "/two-factor/verify-totp", ok: true, inTwoFactorSignIn: false }), null);
});

test("empresas e convites ficam com a empresa certa", () => {
  const created = describeAuthEvent({ path: "/organization/create", ok: true, returned: { id: "t9" }, sessionUserId: "u1" });
  assert.deepEqual(created, { action: "tenant.created", actorId: "u1", tenantId: "t9", targetType: "tenant", targetId: "t9" });
  const invited = describeAuthEvent({
    path: "/organization/invite-member",
    ok: true,
    returned: { id: "i1", organizationId: "t9", role: "operator", email: "x@y.ao" },
    sessionUserId: "u1",
  });
  assert.equal(invited?.action, "member.invited");
  assert.equal(invited?.tenantId, "t9");
  assert.deepEqual(invited?.metadata, { role: "operator" });
  const joined = describeAuthEvent({
    path: "/organization/accept-invitation",
    ok: true,
    returned: { invitation: { id: "i1" }, member: { id: "m1", organizationId: "t9", role: "operator" } },
    sessionUserId: "u2",
  });
  assert.equal(joined?.action, "member.joined");
  assert.equal(joined?.targetId, "m1");
  assert.equal(describeAuthEvent({ path: "/organization/create", ok: false }), null);
  assert.equal(describeAuthEvent({ path: "/get-session", ok: true }), null);
});
