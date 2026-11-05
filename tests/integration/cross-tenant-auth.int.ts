// Acesso cruzado pelas rotas do Better Auth (doc. 08, R-02): um membro da empresa B não chega à empresa A.
// Precisa do servidor local a correr (npm run dev) e de INTEGRATION_BASE_URL=http://localhost:3000.
// Cria contas descartáveis na base de desenvolvimento e apaga-as no fim (a auditoria fica, é só de acrescentar).
import { TERMS_VERSION } from "../../src/modules/terms/domain/terms.ts";
import { resetLocalRateLimits } from "./local-rate-limit.ts";
import { testTaxId } from "./test-tax-id.ts";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";

const BASE = process.env.INTEGRATION_BASE_URL;
const DB = process.env.DATABASE_URL;
// Endereços de teste oficiais do Resend: aceitam o envio sem chegar a ninguém.
const email = (label: string) => `delivered+${label}@resend.dev`;
// Token de teste da Cloudflare: passa com as chaves de teste e é ignorado com o Turnstile desligado.
const CAPTCHA = { "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" };

class Client {
  private cookies = new Map<string, string>();
  /** Página da app (não da API), sem seguir redireccionamentos. */
  async page(path: string) {
    const response = await fetch(`${BASE}${path}`, {
      headers: { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") },
      redirect: "manual",
    });
    await response.arrayBuffer();
    return { status: response.status, location: response.headers.get("location") };
  }
  async call(path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const response = await fetch(`${BASE}/api/auth${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin: BASE!,
        "content-type": "application/json",
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [name, ...rest] = pair.split("=");
      this.cookies.set(name.trim(), rest.join("="));
    }
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: response.status, json: json as Record<string, unknown> | null };
  }
}

describe("acesso cruzado pelas rotas de autenticação", { skip: (!BASE || !DB) && "sem INTEGRATION_BASE_URL" }, () => {
  const run = randomBytes(4).toString("hex");
  const password = `Isolamento-${randomBytes(8).toString("hex")}`;
  const a = new Client();
  const b = new Client();
  let db: PrismaClient;
  let orgA = "";
  let orgB = "";
  const userIds: string[] = [];

  async function signUpAndIn(client: Client, label: string, company: string) {
    const address = email(`${label}-${run}`);
    const signUp = await client.call("/sign-up/email", { name: `Teste ${label}`, email: address, password, acceptTerms: TERMS_VERSION, taxId: testTaxId() }, CAPTCHA);
    assert.equal(signUp.status, 200, `registo ${label}: ${JSON.stringify(signUp.json)}`);
    const user = await db.user.update({ where: { email: address }, data: { emailVerified: true } });
    userIds.push(user.id);
    const signIn = await client.call("/sign-in/email", { email: address, password }, CAPTCHA);
    assert.equal(signIn.status, 200, `login ${label}: ${JSON.stringify(signIn.json)}`);
    const org = await client.call("/organization/create", { name: company, slug: `${label}-${run}` });
    assert.equal(org.status, 200, `empresa ${label}: ${JSON.stringify(org.json)}`);
    // Como no formulário «Criar empresa»: a empresa nova passa a ser a activa.
    const active = await client.call("/organization/set-active", { organizationId: org.json?.id });
    assert.equal(active.status, 200, `empresa activa ${label}: ${JSON.stringify(active.json)}`);
    return String(org.json?.id);
  }

  before(async () => {
    db = createPrismaClient(DB!);
    await resetLocalRateLimits(db, DB!);
    orgA = await signUpAndIn(a, "a", `Empresa A ${run}`);
    orgB = await signUpAndIn(b, "b", `Empresa B ${run}`);
  });

  after(async () => {
    if (!db) return;
    // Dados de teste: as empresas e contas descartáveis saem; as membros e convites vão em cascata.
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB].filter(Boolean) } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  });

  test("B não consegue tornar a empresa A na sua empresa activa", async () => {
    const res = await b.call("/organization/set-active", { organizationId: orgA });
    assert.equal(res.status, 403);
    // O Better Auth deixa a sessão sem empresa; a app repõe a de B no pedido seguinte, nunca a de A.
    const dashboard = await b.page("/app/dashboard");
    assert.equal(dashboard.status, 200, `dashboard de B: ${dashboard.status} ${dashboard.location}`);
    const session = await b.call("/get-session");
    assert.equal((session.json?.session as Record<string, unknown>)?.activeOrganizationId, orgB);
  });

  test("B não lê a empresa A nem a lista de membros", async () => {
    const full = await b.call(`/organization/get-full-organization?organizationId=${orgA}`);
    assert.ok(full.status >= 400 || full.json === null, `empresa A visível para B: ${full.status}`);
    const members = await b.call(`/organization/list-members?organizationId=${orgA}`);
    assert.ok(members.status >= 400, `membros de A visíveis para B: ${members.status}`);
  });

  test("B não altera a empresa A nem convida pessoas para ela", async () => {
    const update = await b.call("/organization/update", { organizationId: orgA, data: { name: "Alterada por B" } });
    assert.ok(update.status >= 400, `B alterou A: ${update.status}`);
    assert.equal((await db.organization.findUniqueOrThrow({ where: { id: orgA } })).name, `Empresa A ${run}`);

    const invite = await b.call("/organization/invite-member", { organizationId: orgA, email: email(`intruso-${run}`), role: "admin" });
    assert.ok(invite.status >= 400, `B convidou para A: ${invite.status}`);
    assert.equal(await db.invitation.count({ where: { organizationId: orgA } }), 0);
  });

  test("um convite de A para outra pessoa não pode ser aceite por B", async () => {
    const invite = await a.call("/organization/invite-member", { organizationId: orgA, email: email(`convidado-${run}`), role: "operator" });
    assert.equal(invite.status, 200, JSON.stringify(invite.json));
    const accept = await b.call("/organization/accept-invitation", { invitationId: invite.json?.id });
    assert.equal(accept.status, 403);
    assert.equal(await db.member.count({ where: { organizationId: orgA } }), 1);
  });

  test("ninguém é convidado como proprietário", async () => {
    const res = await a.call("/organization/invite-member", { organizationId: orgA, email: email(`dono-${run}`), role: "owner" });
    assert.equal(res.status, 400);
    assert.equal(res.json?.code, "ROLE_NOT_INVITABLE");
  });

  test("a auditoria regista a criação de cada empresa na própria empresa", async () => {
    const rows = await db.auditLog.findMany({ where: { action: "tenant.created", targetId: { in: [orgA, orgB] } } });
    assert.deepEqual(rows.map((r) => r.tenantId).sort(), [orgA, orgB].sort());
  });
});
