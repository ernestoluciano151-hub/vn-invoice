// Backoffice (Fase 6.1, D-33): contas da equipa separadas, 2FA obrigatório, 30 minutos sem actividade, cookies que
// não servem do outro lado e auditoria só de acrescentar. Precisa do servidor local (npm run dev) e de
// INTEGRATION_BASE_URL=http://localhost:3000; o backoffice responde em http://admin.localhost:3000.
// Cria contas descartáveis da equipa na base de desenvolvimento; a auditoria fica (é só de acrescentar).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";

const BASE = process.env.INTEGRATION_BASE_URL;
const DB = process.env.DATABASE_URL;
const ADMIN = BASE ? BASE.replace("://localhost", "://admin.localhost").replace("://127.0.0.1", "://admin.localhost") : "";
const CAPTCHA = { "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" };
const LOOPBACK_KEYS = ["0000:0000:0000:0000:0000:0000:0000:0000|", "127.0.0.1|", "::1|"];

class Client {
  cookies = new Map<string, string>();
  origin: string;
  constructor(origin: string) {
    this.origin = origin;
  }
  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  private keep(response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [name, ...rest] = pair.split("=");
      const value = rest.join("=");
      if (/max-age=0/i.test(line) || value === "") this.cookies.delete(name.trim());
      else this.cookies.set(name.trim(), value);
    }
  }
  async page(path: string, origin = this.origin) {
    const response = await fetch(`${origin}${path}`, { headers: { cookie: this.cookieHeader() }, redirect: "manual" });
    await response.arrayBuffer();
    return { status: response.status, location: response.headers.get("location") };
  }
  async call(path: string, body?: unknown, base = "/api/platform-auth", origin = this.origin) {
    const response = await fetch(`${origin}${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { origin, "content-type": "application/json", cookie: this.cookieHeader(), ...CAPTCHA },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    this.keep(response);
    const text = await response.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json };
  }
}

async function totp(uri: string): Promise<string> {
  const secret = new URL(uri).searchParams.get("secret")!;
  return createOTP(base32.decode(secret), { digits: 6, period: 30 }).totp();
}

describe("backoffice: contas da equipa", { skip: (!BASE || !DB) && "sem INTEGRATION_BASE_URL", concurrency: false }, () => {
  const run = randomBytes(4).toString("hex");
  const password = `Equipa-${run}-segura!`;
  let db: PrismaClient;
  const staff = { id: randomUUID(), email: `delivered+staff-${run}@resend.dev`, name: `Suporte ${run}` };
  const client = new Client(ADMIN);
  let totpUri = "";

  const resetLimits = () =>
    db.platformRateLimit.deleteMany({ where: { OR: LOOPBACK_KEYS.map((prefix) => ({ key: { startsWith: prefix } })) } });

  before(async () => {
    if (!["127.0.0.1", "localhost"].includes(new URL(DB!).hostname)) throw new Error("Só numa base local.");
    db = createPrismaClient(DB!);
    await resetLimits();
    await db.platformUser.create({ data: { id: staff.id, email: staff.email, name: staff.name, role: "SUPPORT" } });
  });

  after(async () => {
    await db.platformUser.deleteMany({ where: { id: staff.id } });
    await db.$disconnect();
  });

  test("o registo está desligado e a autenticação de clientes não existe no endereço do backoffice", async () => {
    const signUp = await client.call("/sign-up/email", { email: `delivered+x-${run}@resend.dev`, password, name: "x" });
    assert.equal(signUp.status, 404);
    assert.equal((await client.page("/api/auth/ok")).status, 404);
    assert.equal((await new Client(BASE!).call("/ok", undefined)).status, 404, "a autenticação da equipa não existe no endereço dos clientes");
    assert.equal((await new Client(BASE!).page("/backoffice/entrar")).status, 404);
  });

  test("o link de definir a senha cria a credencial e confirma o email", async () => {
    const request = await client.call("/request-password-reset", { email: staff.email, redirectTo: "/backoffice/definir-senha" });
    assert.equal(request.status, 200);
    const row = await db.platformVerification.findFirst({ where: { value: staff.id, identifier: { startsWith: "reset-password:" } } });
    assert.ok(row, "o pedido fica na tabela da equipa");
    const token = row.identifier.slice("reset-password:".length);
    assert.equal(await db.verification.count({ where: { value: staff.id } }), 0, "nada na tabela dos clientes");

    const reset = await client.call("/reset-password", { newPassword: password, token });
    assert.equal(reset.status, 200);
    const user = await db.platformUser.findUniqueOrThrow({ where: { id: staff.id }, include: { accounts: true } });
    assert.equal(user.emailVerified, true);
    assert.equal(user.accounts.length, 1);
    assert.equal(await db.platformVerification.count({ where: { value: staff.id, identifier: { startsWith: "reset-password:" } } }), 0);
  });

  test("sem 2FA só abre a página de activação; o cookie é da equipa e não serve na área de cliente", async () => {
    await resetLimits();
    const signIn = await client.call("/sign-in/email", { email: staff.email, password });
    assert.equal(signIn.status, 200);
    assert.ok(!signIn.json?.twoFactorRedirect);
    assert.ok([...client.cookies.keys()].some((name) => name.endsWith("vn-staff.session_token")), "cookie com o prefixo da equipa");
    assert.ok(![...client.cookies.keys()].some((name) => name.includes("better-auth")), "nenhum cookie de cliente");

    assert.deepEqual(await client.page("/backoffice"), { status: 307, location: "/backoffice/activar-dois-passos" });
    assert.equal((await client.page("/backoffice/activar-dois-passos")).status, 200);

    // O mesmo cookie enviado à área de cliente não abre sessão nenhuma.
    const customer = await fetch(`${BASE}/api/auth/get-session`, { headers: { cookie: client.cookieHeader() } });
    assert.equal(await customer.text(), "null");
    const app = await client.page("/app", BASE);
    assert.equal(app.status, 307);
    assert.match(app.location ?? "", /\/entrar/);
  });

  test("activar o 2FA grava na tabela da equipa, nunca na dos clientes", async () => {
    await resetLimits();
    const enable = await client.call("/two-factor/enable", { password });
    assert.equal(enable.status, 200);
    totpUri = String(enable.json?.totpURI ?? "");
    assert.match(totpUri, /^otpauth:\/\/totp\/VN%20INVOICE%20Backoffice:/);
    const verify = await client.call("/two-factor/verify-totp", { code: await totp(totpUri) });
    assert.equal(verify.status, 200);
    assert.equal(await db.platformTwoFactor.count({ where: { userId: staff.id } }), 1);
    assert.equal(await db.twoFactor.count({ where: { userId: staff.id } }), 0);
    assert.equal((await client.page("/backoffice")).status, 200);
    // Uma segunda activação (para trocar o telemóvel) é só pelo administrador.
    assert.equal((await client.call("/two-factor/enable", { password })).status, 400);
    assert.equal((await client.call("/two-factor/disable", { password })).status, 404);
  });

  test("cada papel só abre o que pode: o suporte não vê a Equipa", async () => {
    assert.equal((await client.page("/backoffice/equipa")).status, 404);
  });

  test("as páginas de cada papel abrem e as outras dão 404 (Fases 6.2 a 6.6)", async () => {
    const company = await db.organization.findFirstOrThrow({ select: { id: true } });
    const assisted = `/backoffice/empresas/${company.id}/documentos`;
    const pages = [
      "/backoffice",
      "/backoffice/empresas",
      "/backoffice/pagamentos",
      "/backoffice/pagamentos/conciliacao",
      "/backoffice/suporte",
      "/backoffice/comercial",
      "/backoffice/eliminacoes",
      "/backoffice/monitorizacao",
      "/backoffice/equipa",
      "/backoffice/auditoria",
      assisted,
    ];
    const allowed: Record<string, string[]> = {
      SUPPORT: ["/backoffice", "/backoffice/empresas", "/backoffice/suporte", "/backoffice/eliminacoes", assisted],
      FINANCE: ["/backoffice", "/backoffice/empresas", "/backoffice/pagamentos", "/backoffice/pagamentos/conciliacao", "/backoffice/comercial"],
      TECHNICAL: ["/backoffice", "/backoffice/monitorizacao"],
      OPERATOR: ["/backoffice", "/backoffice/empresas", "/backoffice/suporte", "/backoffice/comercial", "/backoffice/eliminacoes"],
      PLATFORM_ADMIN: pages,
    };
    try {
      for (const [role, open] of Object.entries(allowed)) {
        await db.platformUser.update({ where: { id: staff.id }, data: { role } });
        for (const path of pages) {
          assert.equal((await client.page(path)).status, open.includes(path) ? 200 : 404, `${role} ${path}`);
        }
      }
      // Pedido de eliminação, volta da conciliação e documento inexistentes: 404, sem erro.
      assert.equal((await client.page(`/backoffice/eliminacoes/${randomUUID()}`)).status, 404);
      assert.equal((await client.page(`/backoffice/pagamentos/conciliacao/${randomUUID()}`)).status, 404);
      assert.equal((await client.page(`/backoffice/pagamentos/conciliacao/${randomUUID()}/csv`)).status, 404);
      assert.equal((await client.page(`/backoffice/empresas/${randomUUID()}/documentos`)).status, 404);
    } finally {
      await db.platformUser.update({ where: { id: staff.id }, data: { role: "SUPPORT" } });
    }
  });

  test("a entrada pede sempre o código e recusa «confiar neste dispositivo»", async () => {
    await resetLimits();
    await client.call("/sign-out", {});
    const signIn = await client.call("/sign-in/email", { email: staff.email, password });
    assert.equal(signIn.status, 200);
    assert.equal(signIn.json?.twoFactorRedirect, true);
    assert.equal((await client.page("/backoffice")).status, 307, "sem o código não há sessão");
    const trusted = await client.call("/two-factor/verify-totp", { code: await totp(totpUri), trustDevice: true });
    assert.equal(trusted.status, 400);
    assert.equal(trusted.json?.code, "TRUST_DEVICE_NOT_ALLOWED");
    const ok = await client.call("/two-factor/verify-totp", { code: await totp(totpUri) });
    assert.equal(ok.status, 200);
    assert.equal((await client.page("/backoffice")).status, 200);
  });

  test("30 minutos sem actividade terminam a sessão e fica registado", async () => {
    const session = await db.platformSession.findFirstOrThrow({ where: { userId: staff.id }, orderBy: { createdAt: "desc" } });
    assert.ok(session.expiresAt.getTime() - session.createdAt.getTime() <= 8 * 3600 * 1000 + 1000, "8 horas no máximo");
    await db.platformSession.update({ where: { id: session.id }, data: { lastActivityAt: new Date(Date.now() - 31 * 60_000) } });
    assert.deepEqual(await client.page("/backoffice"), { status: 307, location: "/backoffice/entrar?motivo=inactividade" });
    assert.equal(await db.platformSession.count({ where: { id: session.id } }), 0);
    assert.equal(await db.platformAuditLog.count({ where: { action: "platform.session_idle_expired", targetId: session.id } }), 1);
  });

  test("uma conta desactivada não entra", async () => {
    await resetLimits();
    await db.platformUser.update({ where: { id: staff.id }, data: { active: false } });
    const signIn = await client.call("/sign-in/email", { email: staff.email, password });
    assert.equal(signIn.status, 401);
    assert.equal(signIn.json?.code, "INVALID_EMAIL_OR_PASSWORD");
  });

  test("a auditoria do backoffice guarda as entradas e é só de acrescentar", async () => {
    const actions = (await db.platformAuditLog.findMany({ where: { actorId: staff.id }, select: { action: true } })).map((r) => r.action);
    for (const action of ["platform.password_set", "platform.sign_in", "platform.two_factor_enabled", "platform.sign_out"]) {
      assert.ok(actions.includes(action), action);
    }
    const one = await db.platformAuditLog.findFirstOrThrow({ where: { actorId: staff.id } });
    await assert.rejects(db.platformAuditLog.update({ where: { id: one.id }, data: { action: "x" } }), /só de acrescentar/);
    await assert.rejects(db.platformAuditLog.delete({ where: { id: one.id } }), /só de acrescentar/);
  });

  test("a base só aceita os cinco papéis", async () => {
    await assert.rejects(db.platformUser.create({ data: { id: randomUUID(), email: `delivered+bad-${run}@resend.dev`, name: "x", role: "owner" } }), /platform_users_role_check/);
  });
});
