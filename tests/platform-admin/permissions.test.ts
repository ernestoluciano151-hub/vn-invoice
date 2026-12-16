import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  isPlatformRole,
  permissionsOf,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLES,
  platformCan,
  type PlatformPermission,
  type PlatformRole,
} from "../../src/modules/platform-admin/domain/permissions.ts";
import { navFor, PLATFORM_NAV } from "../../src/modules/platform-admin/domain/nav.ts";

// Matriz completa (doc. 03 §2, D-33): cada célula está escrita aqui, para uma mudança na matriz ser deliberada.
const EXPECTED: Record<PlatformRole, readonly PlatformPermission[]> = {
  PLATFORM_ADMIN: PLATFORM_PERMISSIONS,
  OPERATOR: ["company.read", "company.suspend", "company.revoke_sessions", "company.notes", "subscription.read", "plan.read", "settings.read", "deletion.read", "deletion.notes", "support.read"],
  SUPPORT: ["company.read", "company.notes", "company.assisted_read", "subscription.read", "deletion.read", "support.read"],
  FINANCE: ["company.read", "subscription.read", "payment.read", "payment.recheck", "payment.export", "plan.read", "settings.read"],
  TECHNICAL: ["monitoring.read"],
};

describe("matriz de permissões da equipa", () => {
  test("cada papel tem exactamente as permissões previstas", () => {
    for (const role of PLATFORM_ROLES) {
      for (const permission of PLATFORM_PERMISSIONS) {
        assert.equal(platformCan(role, permission), EXPECTED[role].includes(permission), `${role} · ${permission}`);
      }
    }
  });

  test("não existe permissão para confirmar ou aprovar pagamentos (D-06)", () => {
    for (const permission of PLATFORM_PERMISSIONS) {
      assert.doesNotMatch(permission, /confirm|approve|mark_paid|activate/);
    }
  });

  test("só o administrador gere a equipa, a auditoria, os códigos promocionais, publica planos e mexe nas chaves AGT e na revisão AGT", () => {
    for (const role of PLATFORM_ROLES) {
      const admin = role === "PLATFORM_ADMIN";
      assert.equal(platformCan(role, "team.manage"), admin);
      assert.equal(platformCan(role, "audit.read"), admin);
      assert.equal(platformCan(role, "promo.manage"), admin);
      assert.equal(platformCan(role, "plan.publish"), admin);
      assert.equal(platformCan(role, "agt.keys.manage"), admin);
      assert.equal(platformCan(role, "agt.review.read"), admin);
      assert.equal(platformCan(role, "agt.submission.release"), admin);
    }
  });

  test("o técnico não vê dados de clientes; o suporte não suspende nem mexe em pagamentos", () => {
    assert.deepEqual([...permissionsOf("TECHNICAL")], ["monitoring.read"]);
    assert.equal(platformCan("SUPPORT", "company.suspend"), false);
    assert.equal(platformCan("SUPPORT", "payment.read"), false);
    assert.equal(platformCan("FINANCE", "company.suspend"), false);
  });

  test("papéis válidos", () => {
    for (const role of PLATFORM_ROLES) assert.equal(isPlatformRole(role), true);
    for (const value of ["owner", "admin", "platform_admin", "", null, 1]) assert.equal(isPlatformRole(value), false);
  });

  test("a navegação só mostra áreas permitidas", () => {
    assert.deepEqual(navFor("TECHNICAL").map((i) => i.href), ["/backoffice", "/backoffice/monitorizacao"]);
    assert.equal(navFor("PLATFORM_ADMIN").length, PLATFORM_NAV.length);
    assert.ok(!navFor("SUPPORT").some((i) => i.href === "/backoffice/equipa"));
    assert.ok(!navFor("TECHNICAL").some((i) => i.href === "/backoffice/agt"));
  });
});

describe("o backoffice não confirma pagamentos", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  walk("src/app/backoffice");
  walk("src/modules/platform-admin");
  walk("src/components/backoffice");

  test("nenhum ficheiro do backoffice chama a activação de subscrições ou a confirmação de pagamentos", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /activateSubscription|activateFromOrder|settleAttempt|markPaid|confirmPayment/, file);
    }
  });
});
