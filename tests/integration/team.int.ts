// Utilizadores e perfis pelas rotas do Better Auth (doc. 04 §4, doc. 08): limite de utilizadores na fronteira,
// segunda barreira ao aceitar, papéis que não mexem no proprietário, quem é retirado volta à sua empresa e a
// auditoria regista tudo. Precisa do servidor local a correr (npm run dev) e de INTEGRATION_BASE_URL.
// Cria contas descartáveis na base de desenvolvimento e apaga-as no fim (a auditoria fica, é só de acrescentar).
import { TERMS_VERSION } from "../../src/modules/terms/domain/terms.ts";
import { resetLocalRateLimits } from "./local-rate-limit.ts";
import { testTaxId } from "./test-tax-id.ts";
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/lib/server/prisma-factory.ts";
import { trialLimitsFromDb } from "../../src/modules/subscriptions/store.ts";

const BASE = process.env.INTEGRATION_BASE_URL;
const DB = process.env.DATABASE_URL;
// Endereços de teste oficiais do Resend: aceitam o envio sem chegar a ninguém.
const email = (label: string) => `delivered+${label}@resend.dev`;
// Token de teste da Cloudflare: passa com as chaves de teste e é ignorado com o Turnstile desligado.
const CAPTCHA = { "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" };

class Client {
  private cookies = new Map<string, string>();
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

describe("utilizadores e perfis", { skip: (!BASE || !DB) && "sem INTEGRATION_BASE_URL" }, () => {
  const run = randomBytes(4).toString("hex");
  const password = `Equipa-${randomBytes(8).toString("hex")}`;
  const owner = new Client();
  const operator = new Client();
  const admin = new Client();
  const extra1 = new Client();
  const extra2 = new Client();
  const addr = (label: string) => email(`${label}-${run}`);
  let db: PrismaClient;
  let orgA = "";
  let orgC = "";
  const userIds: string[] = [];
  const invitations = new Map<string, string>();
  // NIF de cada pessoa no registo (D-26): a empresa nasce com ele.
  const taxIds = new Map<string, string>(["dono", "operador", "admin", "extra1", "extra2"].map((label) => [label, testTaxId()]));

  async function signUpAndIn(client: Client, label: string) {
    const address = addr(label);
    const signUp = await client.call("/sign-up/email", { name: `Teste ${label}`, email: address, password, acceptTerms: TERMS_VERSION, taxId: taxIds.get(label) ?? testTaxId() }, CAPTCHA);
    assert.equal(signUp.status, 200, `registo ${label}: ${JSON.stringify(signUp.json)}`);
    const user = await db.user.update({ where: { email: address }, data: { emailVerified: true } });
    userIds.push(user.id);
    const signIn = await client.call("/sign-in/email", { email: address, password }, CAPTCHA);
    assert.equal(signIn.status, 200, `login ${label}: ${JSON.stringify(signIn.json)}`);
  }

  async function createCompany(client: Client, label: string) {
    const org = await client.call("/organization/create", { name: `Empresa ${label} ${run}`, slug: `${label}-${run}` });
    assert.equal(org.status, 200, `empresa ${label}: ${JSON.stringify(org.json)}`);
    const active = await client.call("/organization/set-active", { organizationId: org.json?.id });
    assert.equal(active.status, 200);
    return String(org.json?.id);
  }

  async function invite(label: string, role: string) {
    return owner.call("/organization/invite-member", { organizationId: orgA, email: addr(label), role });
  }

  const memberId = async (label: string) =>
    (await db.member.findFirstOrThrow({ where: { organizationId: orgA, user: { email: addr(label) } }, select: { id: true } })).id;

  before(async () => {
    db = createPrismaClient(DB!);
    await resetLocalRateLimits(db, DB!);
    await signUpAndIn(owner, "dono");
    orgA = await createCompany(owner, "dono");
    await signUpAndIn(operator, "operador");
    orgC = await createCompany(operator, "operador");
    await signUpAndIn(admin, "admin");
    await signUpAndIn(extra1, "extra1");
    await signUpAndIn(extra2, "extra2");
  });

  after(async () => {
    if (!db) return;
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgC].filter(Boolean) } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  });

  test("Termos e Condições (D-23): sem a caixa, ou com uma versão antiga, a conta não se cria; com ela, fica a prova", async () => {
    const stranger = new Client();
    const address = addr("sem-termos");
    for (const acceptTerms of [undefined, "2020-01-01-velha"]) {
      const refused = await stranger.call("/sign-up/email", { name: "Sem termos", email: address, password, acceptTerms }, CAPTCHA);
      assert.equal(refused.status, 400);
      assert.equal((refused.json as { code?: string })?.code, "TERMS_NOT_ACCEPTED");
    }
    assert.equal(await db.user.count({ where: { email: address } }), 0);
    const ownerRow = await db.user.findUniqueOrThrow({ where: { email: addr("dono") }, select: { id: true } });
    const proof = await db.termsAcceptance.findFirstOrThrow({ where: { userId: ownerRow.id } });
    assert.equal(proof.termsVersion, TERMS_VERSION);
    assert.equal(proof.source, "sign_up");
    // A prova é só de acrescentar: a base recusa mudá-la ou apagá-la.
    await assert.rejects(db.termsAcceptance.update({ where: { id: proof.id }, data: { termsVersion: "outra" } }));
    await assert.rejects(db.termsAcceptance.delete({ where: { id: proof.id } }));
  });

  test("o limite conta o proprietário e os convites pendentes; na fronteira o convite é recusado", async () => {
    assert.equal((await trialLimitsFromDb(db)).users, 4, "o teste assume os 4 lugares do trial");
    for (const [label, role] of [["operador", "operator"], ["admin", "admin"], ["contabilista", "accountant"]] as const) {
      const res = await invite(label, role);
      assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.json)}`);
      invitations.set(label, String(res.json?.id));
    }
    const refused = await invite("extra1", "operator");
    assert.equal(refused.status, 403);
    assert.equal(refused.json?.code, "USER_LIMIT_REACHED");
    assert.equal(await db.invitation.count({ where: { organizationId: orgA, status: "pending" } }), 3);
  });

  test("reenviar um convite não ocupa outro lugar", async () => {
    const res = await owner.call("/organization/invite-member", { organizationId: orgA, email: addr("contabilista"), role: "accountant", resend: true });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal(await db.invitation.count({ where: { organizationId: orgA, status: "pending" } }), 3);
  });

  test("cancelar um convite liberta o lugar", async () => {
    const cancel = await owner.call("/organization/cancel-invitation", { invitationId: invitations.get("contabilista") });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.json));
    const res = await invite("extra1", "operator");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    invitations.set("extra1", String(res.json?.id));
  });

  test("o operador entra, mas não convida nem retira ninguém", async () => {
    const accept = await operator.call("/organization/accept-invitation", { invitationId: invitations.get("operador") });
    assert.equal(accept.status, 200, JSON.stringify(accept.json));
    const inviting = await operator.call("/organization/invite-member", { organizationId: orgA, email: addr("intruso"), role: "operator" });
    assert.ok(inviting.status >= 400 && inviting.json?.code !== "USER_LIMIT_REACHED", `operador convidou: ${inviting.status} ${JSON.stringify(inviting.json)}`);
    const ownerMember = (await db.member.findFirstOrThrow({ where: { organizationId: orgA, role: "owner" } })).id;
    const removing = await operator.call("/organization/remove-member", { organizationId: orgA, memberIdOrEmail: ownerMember });
    assert.ok(removing.status >= 400, `operador retirou o proprietário: ${removing.status}`);
  });

  test("o administrador não mexe no proprietário e ninguém passa a proprietário", async () => {
    const accept = await admin.call("/organization/accept-invitation", { invitationId: invitations.get("admin") });
    assert.equal(accept.status, 200, JSON.stringify(accept.json));
    const ownerMember = (await db.member.findFirstOrThrow({ where: { organizationId: orgA, role: "owner" } })).id;

    const demote = await admin.call("/organization/update-member-role", { organizationId: orgA, memberId: ownerMember, role: "admin" });
    assert.equal(demote.status, 403, JSON.stringify(demote.json));
    const remove = await admin.call("/organization/remove-member", { organizationId: orgA, memberIdOrEmail: ownerMember });
    assert.ok(remove.status >= 400, `administrador retirou o proprietário: ${remove.status}`);
    const promote = await admin.call("/organization/update-member-role", { organizationId: orgA, memberId: await memberId("operador"), role: "owner" });
    assert.ok(promote.status >= 400, `administrador criou outro proprietário: ${promote.status}`);
    const selfDemote = await owner.call("/organization/update-member-role", { organizationId: orgA, memberId: ownerMember, role: "admin" });
    assert.ok(selfDemote.status >= 400, `a empresa ficou sem proprietário: ${selfDemote.status}`);

    assert.equal((await db.member.findUniqueOrThrow({ where: { id: ownerMember } })).role, "owner");
    assert.equal(await db.member.count({ where: { organizationId: orgA, role: "owner" } }), 1);
  });

  test("o administrador muda o papel de outra pessoa e a mudança fica auditada", async () => {
    const id = await memberId("operador");
    const res = await admin.call("/organization/update-member-role", { organizationId: orgA, memberId: id, role: "accountant" });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal((await db.member.findUniqueOrThrow({ where: { id } })).role, "accountant");
    const back = await owner.call("/organization/update-member-role", { organizationId: orgA, memberId: id, role: "operator" });
    assert.equal(back.status, 200, JSON.stringify(back.json));
    assert.ok(await db.auditLog.count({ where: { tenantId: orgA, action: "member.role_changed", targetId: id } }) >= 2);
  });

  test("ao aceitar, o limite volta a ser verificado (convites criados ao mesmo tempo)", async () => {
    // Três membros e um convite pendente: cheio. Um segundo convite metido à força simula uma corrida.
    const forced = await db.invitation.create({
      data: {
        id: `forced-${run}`,
        organizationId: orgA,
        email: addr("extra2"),
        role: "operator",
        status: "pending",
        expiresAt: new Date(Date.now() + 86_400_000),
        inviterId: (await db.member.findFirstOrThrow({ where: { organizationId: orgA, role: "owner" } })).userId,
      },
    });
    const first = await extra1.call("/organization/accept-invitation", { invitationId: invitations.get("extra1") });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const second = await extra2.call("/organization/accept-invitation", { invitationId: forced.id });
    assert.equal(second.status, 403, JSON.stringify(second.json));
    assert.equal(second.json?.code, "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED");
    assert.equal(await db.member.count({ where: { organizationId: orgA } }), 4);
  });

  test("quem é retirado deixa de entrar na empresa e volta à sua", async () => {
    const res = await owner.call("/organization/remove-member", { organizationId: orgA, memberIdOrEmail: await memberId("operador") });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const dashboard = await operator.page("/app/dashboard");
    assert.equal(dashboard.status, 200, `painel depois de sair: ${dashboard.status} ${dashboard.location}`);
    const session = await operator.call("/get-session");
    assert.equal((session.json?.session as Record<string, unknown>)?.activeOrganizationId, orgC);
    const members = await operator.call(`/organization/list-members?organizationId=${orgA}`);
    assert.ok(members.status >= 400, `ainda vê a equipa de A: ${members.status}`);
  });

  test("a auditoria regista convites, cancelamento, entradas e saída", async () => {
    const rows = await db.auditLog.findMany({ where: { tenantId: orgA }, select: { action: true } });
    const actions = new Set(rows.map((r) => r.action));
    for (const action of ["member.invited", "member.invitation_cancelled", "member.joined", "member.role_changed", "member.removed"]) {
      assert.ok(actions.has(action), `falta ${action}`);
    }
  });
});
