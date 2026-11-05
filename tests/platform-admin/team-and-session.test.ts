import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkTeamChange, cleanReason, TEAM_MESSAGES } from "../../src/modules/platform-admin/domain/team.ts";
import { isIdle, PLATFORM_IDLE_MS, PLATFORM_SESSION_SECONDS, shouldRecordActivity } from "../../src/modules/platform-admin/domain/session-policy.ts";
import { isPlatformHost, loadPlatformConfig, PlatformConfigError } from "../../src/modules/platform-admin/domain/config.ts";

const admin = { id: "a2", role: "PLATFORM_ADMIN" as const, active: true };
const support = { id: "s1", role: "SUPPORT" as const, active: true };

describe("regras da equipa", () => {
  test("ninguém mexe na própria conta", () => {
    assert.equal(checkTeamChange({ actorId: "a2", target: admin, change: { kind: "deactivate" }, activeAdmins: 3 }), TEAM_MESSAGES.self);
  });

  test("a plataforma nunca fica sem administrador activo", () => {
    assert.equal(checkTeamChange({ actorId: "a1", target: admin, change: { kind: "deactivate" }, activeAdmins: 1 }), TEAM_MESSAGES.lastAdmin);
    assert.equal(checkTeamChange({ actorId: "a1", target: admin, change: { kind: "role", newRole: "SUPPORT" }, activeAdmins: 1 }), TEAM_MESSAGES.lastAdmin);
    assert.equal(checkTeamChange({ actorId: "a1", target: admin, change: { kind: "deactivate" }, activeAdmins: 2 }), null);
  });

  test("mudar papel: válido, diferente e numa conta activa", () => {
    assert.equal(checkTeamChange({ actorId: "a1", target: support, change: { kind: "role", newRole: "SUPPORT" }, activeAdmins: 1 }), TEAM_MESSAGES.sameRole);
    assert.equal(checkTeamChange({ actorId: "a1", target: support, change: { kind: "role", newRole: "FINANCE" }, activeAdmins: 1 }), null);
    assert.equal(
      checkTeamChange({ actorId: "a1", target: support, change: { kind: "role", newRole: "owner" as never }, activeAdmins: 1 }),
      TEAM_MESSAGES.invalidRole,
    );
    assert.equal(checkTeamChange({ actorId: "a1", target: { ...support, active: false }, change: { kind: "role", newRole: "FINANCE" }, activeAdmins: 1 }), TEAM_MESSAGES.inactive);
  });

  test("activar e desactivar só mudam o que faz sentido", () => {
    assert.equal(checkTeamChange({ actorId: "a1", target: support, change: { kind: "reactivate" }, activeAdmins: 1 }), TEAM_MESSAGES.alreadyActive);
    assert.equal(checkTeamChange({ actorId: "a1", target: { ...support, active: false }, change: { kind: "deactivate" }, activeAdmins: 1 }), TEAM_MESSAGES.alreadyInactive);
    assert.equal(checkTeamChange({ actorId: "a1", target: { ...support, active: false }, change: { kind: "send_link" }, activeAdmins: 1 }), TEAM_MESSAGES.inactive);
  });

  test("motivo obrigatório, limpo e com tamanho razoável", () => {
    assert.equal(cleanReason("  pedido   do cliente "), "pedido do cliente");
    assert.equal(cleanReason("ok"), null);
    assert.equal(cleanReason("x".repeat(501)), null);
    assert.equal(cleanReason(undefined), null);
  });
});

describe("sessão da equipa", () => {
  const t0 = new Date("2026-11-04T10:00:00Z");
  test("8 horas no máximo e 30 minutos sem actividade", () => {
    assert.equal(PLATFORM_SESSION_SECONDS, 8 * 3600);
    assert.equal(PLATFORM_IDLE_MS, 30 * 60 * 1000);
    assert.equal(isIdle(t0, new Date(t0.getTime() + 29 * 60_000 + 59_000)), false);
    assert.equal(isIdle(t0, new Date(t0.getTime() + 30 * 60_000)), true);
  });
  test("a actividade grava-se de minuto a minuto", () => {
    assert.equal(shouldRecordActivity(t0, new Date(t0.getTime() + 59_000)), false);
    assert.equal(shouldRecordActivity(t0, new Date(t0.getTime() + 60_000)), true);
  });
});

describe("configuração do backoffice", () => {
  const dev = { NODE_ENV: "development", BETTER_AUTH_URL: "http://localhost:3000", BETTER_AUTH_SECRET: "s".repeat(40) };

  test("em desenvolvimento deriva o endereço admin. e um segredo próprio", () => {
    const config = loadPlatformConfig(dev);
    assert.ok(config.enabled);
    assert.equal(config.url, "http://admin.localhost:3000");
    assert.equal(config.host, "admin.localhost:3000");
    assert.notEqual(config.secret, dev.BETTER_AUTH_SECRET);
    assert.equal(config.secret, (loadPlatformConfig(dev) as { secret: string }).secret, "estável");
    assert.equal(config.secureCookies, false);
  });

  test("em produção sem endereço fica desligado; com endereço exige segredo próprio", () => {
    assert.deepEqual(loadPlatformConfig({ NODE_ENV: "production", BETTER_AUTH_URL: "https://vninvoice.co.ao" }), { enabled: false });
    const prod = { NODE_ENV: "production", BETTER_AUTH_URL: "https://vninvoice.co.ao", BETTER_AUTH_SECRET: "c".repeat(40), PLATFORM_AUTH_URL: "https://admin.vninvoice.co.ao" };
    assert.throws(() => loadPlatformConfig(prod), PlatformConfigError);
    assert.throws(() => loadPlatformConfig({ ...prod, PLATFORM_AUTH_SECRET: "c".repeat(40) }), /não pode ser igual/);
    assert.throws(() => loadPlatformConfig({ ...prod, PLATFORM_AUTH_SECRET: "curto" }), /32/);
    const ok = loadPlatformConfig({ ...prod, PLATFORM_AUTH_SECRET: "p".repeat(40) });
    assert.ok(ok.enabled && ok.secureCookies && ok.host === "admin.vninvoice.co.ao");
  });

  test("recusa http fora de endereços locais, caminhos e o mesmo endereço da área de cliente", () => {
    assert.throws(() => loadPlatformConfig({ ...dev, PLATFORM_AUTH_URL: "http://admin.vninvoice.co.ao" }), /https/);
    assert.throws(() => loadPlatformConfig({ ...dev, PLATFORM_AUTH_URL: "http://admin.localhost:3000/x" }), /origem/);
    assert.throws(() => loadPlatformConfig({ ...dev, PLATFORM_AUTH_URL: "http://localhost:3000" }), /diferente/);
  });

  test("o endereço do backoffice reconhece-se pelo Host, sem distinguir maiúsculas", () => {
    const config = loadPlatformConfig(dev);
    assert.equal(isPlatformHost(config, "admin.localhost:3000"), true);
    assert.equal(isPlatformHost(config, "ADMIN.localhost:3000"), true);
    assert.equal(isPlatformHost(config, "localhost:3000"), false);
    assert.equal(isPlatformHost(config, null), false);
    assert.equal(isPlatformHost({ enabled: false }, "admin.localhost:3000"), false);
  });
});
